const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..', '..');

module.exports = {
  PORT: parseInt(process.env.PORT || '3000', 10),
  NODE_ENV: process.env.NODE_ENV || 'development',
  ROOT_DIR,
  DATA_DIR: path.join(ROOT_DIR, 'data'),
  DB_PATH: process.env.DB_PATH || path.join(ROOT_DIR, 'data', 'facebook_clone.sqlite'),
  PUBLIC_DIR: path.join(ROOT_DIR, 'public'),
  UPLOAD_DIR: path.join(ROOT_DIR, 'public', 'uploads'),
  SESSION_TTL_MS: 1000 * 60 * 60 * 24 * 14, // 14 days
  MAX_IMAGE_BYTES: 12 * 1024 * 1024, // 12 MB
  MAX_VIDEO_BYTES: 60 * 1024 * 1024, // 60 MB
  MAX_AUDIO_BYTES: 15 * 1024 * 1024, // 15 MB
};
