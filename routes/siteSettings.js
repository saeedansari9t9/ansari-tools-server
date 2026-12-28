const express = require('express');
const SiteSettings = require('../models/SiteSettings');
const websiteAdminAuth = require('../middleware/websiteAdminAuth');

const router = express.Router();

const DEFAULT_SNOW_EFFECT = {
  enabled: true,
  count: 50,
  speed: 1,
  size: 1,
  opacity: 0.85,
  wind: 0.4,
  style: 'telegram',
  colorMode: 'icy',
  customColor: '#7dd3fc',
  showOnMobile: true,
  showOnAdmin: false,
};

const VALID_STYLES = new Set(['telegram', 'crystals', 'dots']);
const VALID_COLOR_MODES = new Set(['icy', 'purple', 'white', 'custom']);

function clampNumber(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function sanitizeSnowEffect(input = {}, base = DEFAULT_SNOW_EFFECT) {
  const color = typeof input.customColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(input.customColor.trim())
    ? input.customColor.trim()
    : base.customColor;

  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : base.enabled,
    count: Math.round(clampNumber(input.count, 5, 180, base.count)),
    speed: Number(clampNumber(input.speed, 0.3, 3, base.speed).toFixed(2)),
    size: Number(clampNumber(input.size, 0.5, 2.2, base.size).toFixed(2)),
    opacity: Number(clampNumber(input.opacity, 0.15, 1, base.opacity).toFixed(2)),
    wind: Number(clampNumber(input.wind, -2, 2, base.wind).toFixed(2)),
    style: VALID_STYLES.has(input.style) ? input.style : base.style,
    colorMode: VALID_COLOR_MODES.has(input.colorMode) ? input.colorMode : base.colorMode,
    customColor: color,
    showOnMobile: typeof input.showOnMobile === 'boolean' ? input.showOnMobile : base.showOnMobile,
    showOnAdmin: typeof input.showOnAdmin === 'boolean' ? input.showOnAdmin : base.showOnAdmin,
  };
}

async function getOrCreateSettings() {
  let settings = await SiteSettings.findOne({ key: 'default' }).lean();
  if (!settings) {
    settings = await SiteSettings.create({ key: 'default', snowEffect: DEFAULT_SNOW_EFFECT });
    settings = settings.toObject();
  }
  return {
    ...settings,
    snowEffect: sanitizeSnowEffect(settings.snowEffect || {}, DEFAULT_SNOW_EFFECT),
  };
}

// Public endpoint consumed by main website on load
router.get('/public', async (_req, res) => {
  try {
    const settings = await getOrCreateSettings();
    return res.json({ snowEffect: settings.snowEffect });
  } catch (err) {
    console.error('GET /api/site-settings/public error:', err);
    return res.json({ snowEffect: DEFAULT_SNOW_EFFECT });
  }
});

// Admin GET settings
router.get('/', websiteAdminAuth, async (_req, res) => {
  try {
    const settings = await getOrCreateSettings();
    return res.json({ snowEffect: settings.snowEffect });
  } catch (err) {
    console.error('GET /api/site-settings error:', err);
    return res.status(500).json({ message: 'Failed to load site settings' });
  }
});

// Admin PUT update snow settings
router.put('/', websiteAdminAuth, async (req, res) => {
  try {
    const incoming = req.body?.snowEffect || req.body || {};
    const existing = await getOrCreateSettings();
    const snowEffect = sanitizeSnowEffect(incoming, existing.snowEffect);

    const updated = await SiteSettings.findOneAndUpdate(
      { key: 'default' },
      { $set: { key: 'default', snowEffect } },
      { new: true, upsert: true }
    ).lean();

    return res.json({
      message: 'Snowfall settings saved successfully',
      snowEffect: sanitizeSnowEffect(updated.snowEffect, DEFAULT_SNOW_EFFECT),
    });
  } catch (err) {
    console.error('PUT /api/site-settings error:', err);
    return res.status(500).json({ message: 'Failed to update site settings' });
  }
});

module.exports = router;
module.exports.DEFAULT_SNOW_EFFECT = DEFAULT_SNOW_EFFECT;
module.exports.sanitizeSnowEffect = sanitizeSnowEffect;
