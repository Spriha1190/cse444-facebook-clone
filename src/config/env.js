const os = require('os');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const IS_VERCEL = Boolean(process.env.VERCEL);

module.exports = {
  PORT: parseInt(process.env.PORT || '3000', 10),
  NODE_ENV: process.env.NODE_ENV || 'development',
  IS_VERCEL,
  ROOT_DIR,
  DATA_DIR: IS_VERCEL ? path.join(os.tmpdir(), 'fb-data') : path.join(ROOT_DIR, 'data'),
  DB_PATH:
    process.env.DB_PATH ||
    (IS_VERCEL
      ? path.join(os.tmpdir(), 'fb-data', 'facebook_clone.sqlite')
      : path.join(ROOT_DIR, 'data', 'facebook_clone.sqlite')),
  PUBLIC_DIR: path.join(ROOT_DIR, 'public'),
  UPLOAD_DIR: IS_VERCEL ? path.join(os.tmpdir(), 'fb-uploads') : path.join(ROOT_DIR, 'public', 'uploads'),
  SESSION_TTL_MS: 1000 * 60 * 60 * 24 * 14, // 14 days
  MAX_IMAGE_BYTES: IS_VERCEL ? 4 * 1024 * 1024 : 12 * 1024 * 1024,
  MAX_VIDEO_BYTES: IS_VERCEL ? 4 * 1024 * 1024 : 60 * 1024 * 1024,
  MAX_AUDIO_BYTES: IS_VERCEL ? 4 * 1024 * 1024 : 15 * 1024 * 1024,
};
