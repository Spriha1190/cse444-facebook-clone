const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { UPLOAD_DIR, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, MAX_AUDIO_BYTES } = require('../config/env');

const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);
const VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime']);
const AUDIO_MIMES = new Set(['audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/wav']);

const MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/ogg': '.ogv',
  'video/quicktime': '.mov',
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/wav': '.wav',
};

/**
 * Factory Method Pattern:
 * Produces pre-configured Multer upload handlers tailored to each content domain
 * (avatar, cover, post image/video, story, chat attachment).
 */
class MediaUploadFactory {
  static getConfig(kind) {
    switch (kind) {
      case 'avatar':
        return {
          folder: 'avatars',
          allowedMimes: IMAGE_MIMES,
          maxBytes: MAX_IMAGE_BYTES,
          prefix: 'avatar',
        };
      case 'cover':
        return {
          folder: 'covers',
          allowedMimes: IMAGE_MIMES,
          maxBytes: MAX_IMAGE_BYTES,
          prefix: 'cover',
        };
      case 'story':
        return {
          folder: 'stories',
          allowedMimes: new Set([...IMAGE_MIMES, ...VIDEO_MIMES]),
          maxBytes: MAX_VIDEO_BYTES,
          prefix: 'story',
        };
      case 'chat':
        return {
          folder: 'chat',
          allowedMimes: new Set([...IMAGE_MIMES, ...VIDEO_MIMES, ...AUDIO_MIMES]),
          maxBytes: MAX_VIDEO_BYTES,
          prefix: 'chat',
        };
      case 'post':
      default:
        return {
          folder: 'posts',
          allowedMimes: new Set([...IMAGE_MIMES, ...VIDEO_MIMES]),
          maxBytes: Math.max(MAX_VIDEO_BYTES, MAX_AUDIO_BYTES),
          prefix: 'post',
        };
    }
  }

  static createUploader(kind, fieldName = 'media') {
    const cfg = MediaUploadFactory.getConfig(kind);
    const destDir = path.join(UPLOAD_DIR, cfg.folder);
    fs.mkdirSync(destDir, { recursive: true });

    const storage = multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, destDir),
      filename: (_req, file, cb) => {
        const ext = MIME_TO_EXT[file.mimetype] || path.extname(file.originalname || '').toLowerCase() || '.bin';
        const safeExt = /^\.[a-z0-9]{1,5}$/.test(ext) ? ext : '.bin';
        cb(null, `${cfg.prefix}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${safeExt}`);
      },
    });

    const uploader = multer({
      storage,
      limits: { fileSize: cfg.maxBytes },
      fileFilter: (_req, file, cb) => {
        if (!cfg.allowedMimes.has(file.mimetype)) {
          const err = new Error(`Unsupported file format (${file.mimetype}) for ${kind} upload.`);
          err.statusCode = 400;
          return cb(err);
        }
        return cb(null, true);
      },
    });

    return uploader.single(fieldName);
  }

  static classifyMediaType(mimetype = '') {
    if (IMAGE_MIMES.has(mimetype)) return 'image';
    if (VIDEO_MIMES.has(mimetype)) return 'video';
    if (AUDIO_MIMES.has(mimetype)) return 'audio';
    return 'none';
  }
}

module.exports = MediaUploadFactory;
