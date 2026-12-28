const mongoose = require('mongoose');

const snowEffectSchema = new mongoose.Schema(
  {
    enabled: { type: Boolean, default: true },
    count: { type: Number, default: 50, min: 5, max: 180 },
    speed: { type: Number, default: 1, min: 0.3, max: 3 },
    size: { type: Number, default: 1, min: 0.5, max: 2.2 },
    opacity: { type: Number, default: 0.85, min: 0.15, max: 1 },
    wind: { type: Number, default: 0.4, min: -2, max: 2 },
    style: {
      type: String,
      enum: ['telegram', 'crystals', 'dots'],
      default: 'telegram',
    },
    colorMode: {
      type: String,
      enum: ['icy', 'purple', 'white', 'custom'],
      default: 'icy',
    },
    customColor: { type: String, default: '#7dd3fc' },
    showOnMobile: { type: Boolean, default: true },
    showOnAdmin: { type: Boolean, default: false },
  },
  { _id: false }
);

const siteSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'default',
    },
    snowEffect: {
      type: snowEffectSchema,
      default: () => ({}),
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('SiteSettings', siteSettingsSchema);
