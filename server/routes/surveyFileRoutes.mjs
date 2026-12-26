import express from 'express';
import multer from 'multer';
import { verifyToken } from '../utils/verifyUser.mjs';
import { uploadLimiter } from '../lib/rateLimit.ts';
import {
  uploadSurveyFile,
  getSurveyFileDownloadUrl,
  deleteSurveyFile,
} from '../controllers/surveyFileController.mjs';

const router = express.Router();

const surveyFileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
});

const handleMulterError = (err, _req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ success: false, error: 'File too large. Maximum size is 25MB.' });
    }
    return res.status(400).json({ success: false, error: err.message });
  }
  return next(err);
};

router.post(
  '/:surveyId/files',
  verifyToken,
  uploadLimiter,
  surveyFileUpload.single('file'),
  handleMulterError,
  uploadSurveyFile,
);
router.get('/:surveyId/files/:fileId', verifyToken, getSurveyFileDownloadUrl);
router.delete('/:surveyId/files/:fileId', verifyToken, deleteSurveyFile);

export default router;
