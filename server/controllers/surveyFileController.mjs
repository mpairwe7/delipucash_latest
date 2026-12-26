import { uploadFile, generateObjectKey, getSignedDownloadUrl, deleteFile } from '../lib/r2.mjs';
import prisma from '../lib/prisma.mjs';
import { isValidUuid } from '../lib/validation.ts';
import { logger } from '../lib/logger.ts';

const MAX_FILE_SIZE = 25 * 1024 * 1024;
const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
  'text/csv',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/zip',
  'application/x-zip-compressed',
];

function sanitizeDownloadFilename(name) {
  return String(name || 'download').replace(/["\\\r\n]/g, '_').slice(0, 120);
}

export async function uploadSurveyFile(req, res) {
  const { surveyId } = req.params;
  const { questionId } = req.body || {};
  const userId = req.user.id;

  if (!isValidUuid(surveyId) || !isValidUuid(questionId)) {
    return res.status(400).json({ success: false, error: 'Valid surveyId and questionId are required' });
  }
  if (!req.file) {
    return res.status(400).json({ success: false, error: 'No file provided' });
  }
  if (req.file.size > MAX_FILE_SIZE) {
    return res.status(400).json({ success: false, error: 'File too large. Maximum size is 25MB' });
  }
  if (!ALLOWED_MIME_TYPES.includes(req.file.mimetype)) {
    return res.status(400).json({ success: false, error: `File type "${req.file.mimetype}" is not allowed` });
  }

  const survey = await prisma.survey.findUnique({
    where: { id: surveyId },
    include: { uploads: { where: { id: questionId }, select: { id: true, type: true } } },
  });
  if (!survey) return res.status(404).json({ success: false, error: 'Survey not found' });

  const now = new Date();
  if ((survey.startDate && now < survey.startDate) || (survey.endDate && now > survey.endDate)) {
    return res.status(400).json({ success: false, error: 'Survey is not currently accepting uploads' });
  }

  const question = survey.uploads?.[0];
  if (!question) return res.status(404).json({ success: false, error: 'Question not found in this survey' });
  if (question.type !== 'file_upload') {
    return res.status(400).json({ success: false, error: 'This question does not accept file uploads' });
  }

  try {
    const r2Key = generateObjectKey('survey-files', req.file.originalname, userId);
    const safeName = sanitizeDownloadFilename(req.file.originalname);
    const uploadResult = await uploadFile(
      req.file.buffer,
      r2Key,
      req.file.mimetype,
      { surveyId, questionId, userId },
      { contentDisposition: `attachment; filename="${safeName}"` },
    );

    const fileRecord = await prisma.surveyFileUpload.create({
      data: {
        surveyId,
        questionId,
        userId,
        fileName: safeName,
        fileSize: req.file.size,
        mimeType: req.file.mimetype,
        r2Key,
        r2Etag: uploadResult.etag || null,
        status: 'uploaded',
      },
    });

    const downloadUrl = await getSignedDownloadUrl(r2Key, 3600, {
      responseContentDisposition: `attachment; filename="${safeName}"`,
    });

    return res.status(201).json({
      success: true,
      data: {
        id: fileRecord.id,
        fileName: fileRecord.fileName,
        fileSize: fileRecord.fileSize,
        mimeType: fileRecord.mimeType,
        downloadUrl,
        uploadedAt: fileRecord.uploadedAt,
      },
    });
  } catch (error) {
    logger.error({ surveyId, err: error.message }, 'survey_file_upload_failed');
    return res.status(500).json({ success: false, error: 'Failed to upload file' });
  }
}

export async function getSurveyFileDownloadUrl(req, res) {
  const { surveyId, fileId } = req.params;
  const userId = req.user.id;
  if (!isValidUuid(surveyId) || !isValidUuid(fileId)) {
    return res.status(400).json({ success: false, error: 'Invalid identifiers' });
  }

  const fileRecord = await prisma.surveyFileUpload.findFirst({
    where: { id: fileId, surveyId },
    include: { survey: { select: { userId: true } } },
  });
  if (!fileRecord) return res.status(404).json({ success: false, error: 'File not found' });

  const isPrivileged = req.user?.role === 'ADMIN' || req.user?.role === 'MODERATOR';
  if (fileRecord.userId !== userId && fileRecord.survey.userId !== userId && !isPrivileged) {
    return res.status(403).json({ success: false, error: 'Access denied' });
  }

  const safeName = sanitizeDownloadFilename(fileRecord.fileName);
  const downloadUrl = await getSignedDownloadUrl(fileRecord.r2Key, 3600, {
    responseContentDisposition: `attachment; filename="${safeName}"`,
  });

  return res.json({
    success: true,
    data: {
      id: fileRecord.id,
      fileName: fileRecord.fileName,
      mimeType: fileRecord.mimeType,
      fileSize: fileRecord.fileSize,
      downloadUrl,
    },
  });
}

export async function deleteSurveyFile(req, res) {
  const { surveyId, fileId } = req.params;
  const userId = req.user.id;
  if (!isValidUuid(surveyId) || !isValidUuid(fileId)) {
    return res.status(400).json({ success: false, error: 'Invalid identifiers' });
  }

  const fileRecord = await prisma.surveyFileUpload.findFirst({
    where: { id: fileId, surveyId },
    include: { survey: { select: { userId: true } } },
  });
  if (!fileRecord) return res.status(404).json({ success: false, error: 'File not found' });

  const isPrivileged = req.user?.role === 'ADMIN' || req.user?.role === 'MODERATOR';
  if (fileRecord.userId !== userId && fileRecord.survey.userId !== userId && !isPrivileged) {
    return res.status(403).json({ success: false, error: 'Access denied' });
  }

  await deleteFile(fileRecord.r2Key);
  await prisma.surveyFileUpload.delete({ where: { id: fileId } });
  return res.json({ success: true, message: 'File deleted' });
}
