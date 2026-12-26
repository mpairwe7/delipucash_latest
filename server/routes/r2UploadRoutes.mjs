import express from 'express';
import multer from 'multer';
import { verifyToken } from '../utils/verifyUser.mjs';
import { uploadLimiter } from '../lib/rateLimit.ts';
import {
  uploadVideoToR2,
  uploadThumbnailToR2,
  uploadAvatarToR2,
  getPresignedUploadUrl,
  getPresignedDownloadUrl,
  finalizePresignedVideoUpload,
  deleteVideoFromR2,
  uploadLivestreamChunk,
  finalizeLivestreamRecording,
  validateUploadRequest,
  uploadAdMediaToR2,
} from '../controllers/r2UploadController.mjs';

const router = express.Router();
const memoryStorage = multer.memoryStorage();

const ALLOWED_VIDEO_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/x-msvideo',
  'video/webm',
  'video/x-matroska',
  'video/3gpp',
  'video/x-m4v',
];

const ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
];

const videoUpload = multer({
  storage: memoryStorage,
  limits: { fileSize: 500 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_VIDEO_TYPES.includes(file.mimetype)) cb(null, true);
    else cb(new Error(`Invalid video type: ${file.mimetype}`));
  },
});

const thumbnailUpload = multer({
  storage: memoryStorage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_TYPES.includes(file.mimetype)) cb(null, true);
    else cb(new Error(`Invalid image type: ${file.mimetype}`));
  },
});

const avatarUpload = multer({
  storage: memoryStorage,
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_TYPES.includes(file.mimetype)) cb(null, true);
    else cb(new Error(`Invalid image type: ${file.mimetype}`));
  },
});

const mediaUpload = multer({
  storage: memoryStorage,
  limits: { fileSize: 500 * 1024 * 1024, files: 2 },
  fileFilter: (_req, file, cb) => {
    if ([...ALLOWED_VIDEO_TYPES, ...ALLOWED_IMAGE_TYPES].includes(file.mimetype)) cb(null, true);
    else cb(new Error(`Invalid file type: ${file.mimetype}`));
  },
});

const chunkUpload = multer({
  storage: memoryStorage,
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_VIDEO_TYPES.includes(file.mimetype) || file.mimetype === 'application/octet-stream') {
      cb(null, true);
    } else {
      cb(new Error(`Invalid chunk type: ${file.mimetype}`));
    }
  },
});

const handleMulterError = (err, _req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
      success: false,
      error: err.code === 'LIMIT_FILE_SIZE' ? 'FILE_TOO_LARGE' : 'UPLOAD_ERROR',
      message: err.message,
    });
  }
  if (err) {
    if (err.statusCode) return next(err);
    return res.status(400).json({
      success: false,
      error: 'INVALID_FILE',
      message: err.message,
    });
  }
  return next();
};

router.use(verifyToken, uploadLimiter);

router.post('/upload/video', videoUpload.single('video'), handleMulterError, uploadVideoToR2);
router.post('/upload/thumbnail', thumbnailUpload.single('thumbnail'), handleMulterError, uploadThumbnailToR2);
router.post('/upload/avatar', avatarUpload.single('avatar'), handleMulterError, uploadAvatarToR2);
router.post(
  '/upload/media',
  mediaUpload.fields([
    { name: 'video', maxCount: 1 },
    { name: 'thumbnail', maxCount: 1 },
  ]),
  handleMulterError,
  uploadVideoToR2,
);
router.post('/upload/validate', validateUploadRequest);
router.post('/upload/ad-media', mediaUpload.single('media'), handleMulterError, uploadAdMediaToR2);
router.post('/presign/upload', getPresignedUploadUrl);
router.post('/presign/download', getPresignedDownloadUrl);
router.post('/upload/finalize-video', finalizePresignedVideoUpload);
router.post('/livestream/chunk', chunkUpload.single('chunk'), handleMulterError, uploadLivestreamChunk);
router.post('/livestream/finalize', finalizeLivestreamRecording);
// Express 5 named wildcard syntax (req.params.key is an array of path segments)
router.delete('/delete/*key', deleteVideoFromR2);

export default router;
