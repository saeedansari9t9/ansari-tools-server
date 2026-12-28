const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_SNOW_EFFECT, sanitizeSnowEffect } = require('../routes/siteSettings');

test('sanitizeSnowEffect clamps ranges and preserves defaults on invalid inputs', () => {
  const sanitized = sanitizeSnowEffect({
    enabled: false,
    count: 999,
    speed: -5,
    size: 10,
    opacity: 0.01,
    wind: 9,
    style: 'invalid-style',
    colorMode: 'invalid-color',
    customColor: 'not-a-hex',
    showOnMobile: false,
    showOnAdmin: true,
  });

  assert.equal(sanitized.enabled, false);
  assert.equal(sanitized.count, 180);
  assert.equal(sanitized.speed, 0.3);
  assert.equal(sanitized.size, 2.2);
  assert.equal(sanitized.opacity, 0.15);
  assert.equal(sanitized.wind, 2);
  assert.equal(sanitized.style, DEFAULT_SNOW_EFFECT.style);
  assert.equal(sanitized.colorMode, DEFAULT_SNOW_EFFECT.colorMode);
  assert.equal(sanitized.customColor, DEFAULT_SNOW_EFFECT.customColor);
  assert.equal(sanitized.showOnMobile, false);
  assert.equal(sanitized.showOnAdmin, true);
});

test('sanitizeSnowEffect accepts valid custom settings', () => {
  const sanitized = sanitizeSnowEffect({
    enabled: true,
    count: 75,
    speed: 1.4,
    size: 1.25,
    opacity: 0.9,
    wind: -0.8,
    style: 'crystals',
    colorMode: 'custom',
    customColor: '#A855F7',
  });

  assert.equal(sanitized.count, 75);
  assert.equal(sanitized.style, 'crystals');
  assert.equal(sanitized.colorMode, 'custom');
  assert.equal(sanitized.customColor, '#A855F7');
});
