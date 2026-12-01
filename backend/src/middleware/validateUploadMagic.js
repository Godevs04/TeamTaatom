/**
 * Reject multipart uploads whose bytes do not match an allowed image type.
 * Client-provided `mimetype` alone is spoofable — sniff magic bytes after multer.
 */
const FileType = require('file-type');
const logger = require('../utils/logger');

const IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
]);

async function sniffImageFile(file) {
  if (!file?.buffer || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    const err = new Error('Empty upload');
    err.statusCode = 400;
    throw err;
  }
  const detected = await FileType.fromBuffer(file.buffer);
  if (!detected || !IMAGE_MIMES.has(detected.mime)) {
    const err = new Error('File content is not a supported image');
    err.statusCode = 400;
    throw err;
  }
  // Prefer sniffed type over client-declared mimetype
  file.mimetype = detected.mime;
  return file;
}

function collectFiles(req) {
  const out = [];
  if (req.file) out.push(req.file);
  if (Array.isArray(req.files)) {
    out.push(...req.files);
  } else if (req.files && typeof req.files === 'object') {
    for (const value of Object.values(req.files)) {
      if (Array.isArray(value)) out.push(...value);
      else if (value) out.push(value);
    }
  }
  return out;
}

/**
 * Express middleware: run after multer. Validates every uploaded file buffer.
 */
async function validateImageUploads(req, res, next) {
  try {
    const files = collectFiles(req);
    if (files.length === 0) return next();
    await Promise.all(files.map((f) => sniffImageFile(f)));
    return next();
  } catch (err) {
    logger.warn('Upload magic-byte validation failed', {
      message: err.message,
      path: req.path,
    });
    return res.status(err.statusCode || 400).json({
      success: false,
      message: err.message || 'Invalid upload',
    });
  }
}

module.exports = {
  validateImageUploads,
  sniffImageFile,
  IMAGE_MIMES,
};
