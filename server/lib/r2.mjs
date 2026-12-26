import 'dotenv/config';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import crypto from 'node:crypto';
import { createLogger } from './logger.ts';

const log = createLogger('r2');

const R2_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || '';
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID || '';
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY || '';
const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME || '';
const R2_PUBLIC_URL = (process.env.R2_PUBLIC_URL || '').replace(/\/+$/, '');

const missingVars = Object.entries({
  CLOUDFLARE_ACCOUNT_ID: R2_ACCOUNT_ID,
  R2_ACCESS_KEY_ID: R2_ACCESS_KEY_ID,
  R2_SECRET_ACCESS_KEY: R2_SECRET_ACCESS_KEY,
  R2_BUCKET_NAME: R2_BUCKET_NAME,
})
  .filter(([, value]) => !value)
  .map(([key]) => key);

if (missingVars.length > 0 && process.env.NODE_ENV !== 'test') {
  log.warn({ missingVars }, 'Missing R2 environment variables');
}

export const r2Client = new S3Client({
  region: 'auto',
  endpoint: `https://${R2_ACCOUNT_ID || 'unconfigured'}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
  },
});

export const ALLOWED_VIDEO_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/x-msvideo',
  'video/webm',
  'video/x-matroska',
  'video/3gpp',
  'video/x-m4v',
];

export const ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
];

export const FILE_LIMITS = {
  FREE_VIDEO_MAX_SIZE: 40 * 1024 * 1024,
  PREMIUM_VIDEO_MAX_SIZE: 500 * 1024 * 1024,
  THUMBNAIL_MAX_SIZE: 5 * 1024 * 1024,
  AVATAR_MAX_SIZE: 2 * 1024 * 1024,
  LIVESTREAM_CHUNK_SIZE: 5 * 1024 * 1024,
  MULTIPART_THRESHOLD: 10 * 1024 * 1024,
};

export const URL_EXPIRY = {
  SIGNED_URL_EXPIRY: 3600,
  UPLOAD_URL_EXPIRY: 900,
  DOWNLOAD_URL_EXPIRY: 86400,
};

export const STORAGE_PATHS = {
  VIDEOS: 'videos',
  THUMBNAILS: 'thumbnails',
  AVATARS: 'avatars',
  LIVESTREAMS: 'livestreams',
  SURVEY_FILES: 'survey-files',
  EXPORTS: 'exports',
  TEMP: 'temp',
};

const SAFE_SEGMENT_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_SESSION_ID_RE = /^[a-zA-Z0-9_-]{4,128}$/;
const SAFE_EXT_RE = /^[a-z0-9]{1,10}$/;

export function isValidSessionId(sessionId) {
  return typeof sessionId === 'string' && SAFE_SESSION_ID_RE.test(sessionId);
}

export function isSafeR2Key(key) {
  if (typeof key !== 'string' || key.length === 0 || key.length > 512) return false;
  if (key.startsWith('/') || key.includes('..') || key.includes('\\') || key.includes('\0')) return false;
  return /^[a-zA-Z0-9/_.-]+$/.test(key);
}

export function generateObjectKey(prefix, originalName, userId = null) {
  const safePrefix = String(prefix || '')
    .split('/')
    .filter((p) => SAFE_SEGMENT_RE.test(p))
    .join('/');
  if (!safePrefix) {
    throw new Error('Invalid R2 storage prefix');
  }

  let safeUserId = '';
  if (userId !== null && userId !== undefined) {
    if (!SAFE_SEGMENT_RE.test(String(userId))) {
      throw new Error('Invalid userId for R2 object key');
    }
    safeUserId = `${userId}/`;
  }

  const baseName = String(originalName || 'file');
  const dotIdx = baseName.lastIndexOf('.');
  const rawExt = dotIdx !== -1 ? baseName.slice(dotIdx + 1).toLowerCase() : '';
  const extension = SAFE_EXT_RE.test(rawExt) ? rawExt : 'bin';
  const nameWithoutExt = dotIdx !== -1 ? baseName.slice(0, dotIdx) : baseName;
  const sanitizedName = nameWithoutExt.replace(/[^a-zA-Z0-9-_]/g, '_').slice(0, 50) || 'file';

  const timestamp = Date.now();
  const randomId = crypto.randomBytes(8).toString('hex');
  return `${safePrefix}/${safeUserId}${timestamp}_${randomId}_${sanitizedName}.${extension}`;
}

export function getPublicUrl(key) {
  if (R2_PUBLIC_URL) {
    return `${R2_PUBLIC_URL}/${key}`;
  }
  return `https://${R2_BUCKET_NAME}.${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${key}`;
}

export function validateFileType(mimeType, type) {
  const allowedTypes = type === 'video' ? ALLOWED_VIDEO_TYPES : ALLOWED_IMAGE_TYPES;
  if (!allowedTypes.includes(mimeType)) {
    return {
      valid: false,
      error: `Invalid ${type} type. Allowed: ${allowedTypes.join(', ')}`,
    };
  }
  return { valid: true };
}

export function validateFileSize(size, type, isPremium = false) {
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
    return { valid: false, error: 'File size must be a positive number' };
  }

  let maxSize;
  if (type === 'avatar') {
    maxSize = FILE_LIMITS.AVATAR_MAX_SIZE;
  } else if (type === 'thumbnail') {
    maxSize = FILE_LIMITS.THUMBNAIL_MAX_SIZE;
  } else if (type === 'video') {
    maxSize = isPremium ? FILE_LIMITS.PREMIUM_VIDEO_MAX_SIZE : FILE_LIMITS.FREE_VIDEO_MAX_SIZE;
  } else {
    return { valid: false, error: `Unknown file type category: ${String(type)}` };
  }

  if (size > maxSize) {
    const maxSizeMB = (maxSize / (1024 * 1024)).toFixed(0);
    return { valid: false, error: `File size exceeds ${maxSizeMB}MB limit`, maxSize };
  }

  return { valid: true, maxSize };
}

export async function uploadFile(buffer, key, mimeType, metadata = {}, options = {}) {
  const cacheControl = options.cacheControl ?? 'public, max-age=31536000, immutable';
  const command = new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    Body: buffer,
    ContentType: mimeType,
    Metadata: {
      ...metadata,
      uploadedAt: new Date().toISOString(),
    },
    CacheControl: cacheControl,
    ...(options.contentDisposition ? { ContentDisposition: options.contentDisposition } : {}),
  });

  const result = await r2Client.send(command);
  return {
    key,
    url: getPublicUrl(key),
    bucket: R2_BUCKET_NAME,
    size: buffer.length,
    mimeType,
    etag: result.ETag?.replace(/"/g, '') || '',
  };
}

export async function uploadVideo(buffer, originalName, mimeType, userId = null, options = {}) {
  const typeValidation = validateFileType(mimeType, 'video');
  if (!typeValidation.valid) throw new Error(typeValidation.error);

  const sizeValidation = validateFileSize(buffer.length, 'video', options.isPremium);
  if (!sizeValidation.valid) throw new Error(sizeValidation.error);

  const key = generateObjectKey(STORAGE_PATHS.VIDEOS, originalName, userId);
  if (buffer.length > FILE_LIMITS.MULTIPART_THRESHOLD) {
    return uploadMultipart(buffer, key, mimeType, options.metadata);
  }
  return uploadFile(buffer, key, mimeType, options.metadata);
}

export async function uploadThumbnail(buffer, originalName, mimeType, userId = null) {
  const typeValidation = validateFileType(mimeType, 'image');
  if (!typeValidation.valid) throw new Error(typeValidation.error);

  const sizeValidation = validateFileSize(buffer.length, 'thumbnail');
  if (!sizeValidation.valid) throw new Error(sizeValidation.error);

  const key = generateObjectKey(STORAGE_PATHS.THUMBNAILS, originalName, userId);
  return uploadFile(buffer, key, mimeType);
}

export async function uploadAvatar(buffer, originalName, mimeType, userId) {
  const typeValidation = validateFileType(mimeType, 'image');
  if (!typeValidation.valid) throw new Error(typeValidation.error);

  const sizeValidation = validateFileSize(buffer.length, 'avatar');
  if (!sizeValidation.valid) throw new Error(sizeValidation.error);

  const key = generateObjectKey(STORAGE_PATHS.AVATARS, originalName, userId);
  return uploadFile(buffer, key, mimeType);
}

export async function uploadLivestreamRecording(buffer, sessionId, chunkIndex = null, mimeType = 'video/mp4') {
  if (!isValidSessionId(sessionId)) {
    throw new Error('Invalid livestream sessionId');
  }
  if (chunkIndex !== null && (!Number.isInteger(chunkIndex) || chunkIndex < 0)) {
    throw new Error('Invalid livestream chunkIndex');
  }
  const filename =
    chunkIndex !== null ? `${sessionId}_chunk_${chunkIndex}.mp4` : `${sessionId}_recording.mp4`;
  const key = `${STORAGE_PATHS.LIVESTREAMS}/${sessionId}/${filename}`;
  return uploadFile(buffer, key, mimeType, { sessionId });
}

export async function uploadMultipart(buffer, key, mimeType, metadata = {}) {
  const chunkSize = FILE_LIMITS.LIVESTREAM_CHUNK_SIZE;
  let uploadId;

  try {
    const createResult = await r2Client.send(
      new CreateMultipartUploadCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
        ContentType: mimeType,
        Metadata: { ...metadata, uploadedAt: new Date().toISOString() },
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
    uploadId = createResult.UploadId;

    const parts = [];
    const totalParts = Math.ceil(buffer.length / chunkSize);

    for (let i = 0; i < totalParts; i++) {
      const start = i * chunkSize;
      const end = Math.min(start + chunkSize, buffer.length);
      const chunk = buffer.subarray(start, end);

      const partResult = await r2Client.send(
        new UploadPartCommand({
          Bucket: R2_BUCKET_NAME,
          Key: key,
          UploadId: uploadId,
          PartNumber: i + 1,
          Body: chunk,
        }),
      );
      parts.push({ PartNumber: i + 1, ETag: partResult.ETag });
    }

    const completeResult = await r2Client.send(
      new CompleteMultipartUploadCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: { Parts: parts },
      }),
    );

    return {
      key,
      url: getPublicUrl(key),
      bucket: R2_BUCKET_NAME,
      size: buffer.length,
      mimeType,
      etag: completeResult.ETag?.replace(/"/g, '') || '',
    };
  } catch (error) {
    if (uploadId) {
      await r2Client
        .send(new AbortMultipartUploadCommand({ Bucket: R2_BUCKET_NAME, Key: key, UploadId: uploadId }))
        .catch((abortErr) => log.error({ err: abortErr.message }, 'Failed to abort multipart upload'));
    }
    throw new Error(`Failed to upload file: ${error.message}`, { cause: error });
  }
}

export async function getSignedDownloadUrl(
  key,
  expiresIn = URL_EXPIRY.SIGNED_URL_EXPIRY,
  options = {},
) {
  const safeExpiry = Math.min(Math.max(Number(expiresIn) || URL_EXPIRY.SIGNED_URL_EXPIRY, 60), 86400);
  const command = new GetObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    ...(options.responseContentDisposition
      ? { ResponseContentDisposition: options.responseContentDisposition }
      : {}),
  });
  return getSignedUrl(r2Client, command, { expiresIn: safeExpiry });
}

export async function getSignedUploadUrl(
  key,
  mimeType,
  expiresIn = URL_EXPIRY.UPLOAD_URL_EXPIRY,
  options = {},
) {
  const command = new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    ContentType: mimeType,
    CacheControl: options.cacheControl ?? 'public, max-age=31536000, immutable',
    ...(Number.isFinite(options.contentLength) && options.contentLength > 0
      ? { ContentLength: options.contentLength }
      : {}),
  });
  const url = await getSignedUrl(r2Client, command, { expiresIn });
  return { url, key };
}

export async function deleteFile(key) {
  await r2Client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }));
  return true;
}

export async function fileExists(key) {
  try {
    await r2Client.send(new HeadObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }));
    return true;
  } catch (error) {
    if (error.name === 'NotFound' || error.$metadata?.httpStatusCode === 404) return false;
    throw error;
  }
}

export async function getFileMetadata(key) {
  try {
    const result = await r2Client.send(new HeadObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }));
    return {
      size: result.ContentLength || 0,
      mimeType: result.ContentType || 'application/octet-stream',
      lastModified: result.LastModified || new Date(),
      etag: result.ETag?.replace(/"/g, '') || '',
    };
  } catch (error) {
    if (error.name === 'NotFound' || error.$metadata?.httpStatusCode === 404) return null;
    throw error;
  }
}

export async function listFiles(prefix, maxKeys = 1000) {
  const result = await r2Client.send(
    new ListObjectsV2Command({ Bucket: R2_BUCKET_NAME, Prefix: prefix, MaxKeys: maxKeys }),
  );
  return (result.Contents || []).map((item) => ({
    key: item.Key,
    size: item.Size || 0,
    lastModified: item.LastModified || new Date(),
  }));
}

export async function createLivestreamSession(sessionId) {
  if (!isValidSessionId(sessionId)) throw new Error('Invalid livestream sessionId');
  const uploadPrefix = `${STORAGE_PATHS.LIVESTREAMS}/${sessionId}`;
  await uploadFile(
    Buffer.from(JSON.stringify({ sessionId, startedAt: new Date().toISOString(), status: 'active' })),
    `${uploadPrefix}/_session.json`,
    'application/json',
  );
  return { sessionId, uploadPrefix };
}

function chunkNumber(key) {
  const m = /_chunk_(\d+)\.mp4$/.exec(key);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

export async function finalizeLivestreamSession(sessionId) {
  if (!isValidSessionId(sessionId)) throw new Error('Invalid livestream sessionId');
  const prefix = `${STORAGE_PATHS.LIVESTREAMS}/${sessionId}/`;
  const files = await listFiles(prefix);

  const chunks = files
    .filter((f) => f.key.includes('_chunk_') || f.key.endsWith('_recording.mp4'))
    .sort((a, b) => chunkNumber(a.key) - chunkNumber(b.key) || a.key.localeCompare(b.key));

  if (chunks.length === 0) {
    throw new Error('No recording found for session');
  }

  const totalSize = chunks.reduce((sum, chunk) => sum + chunk.size, 0);
  const lastChunk = chunks[chunks.length - 1];
  return {
    recordingUrl: getPublicUrl(lastChunk.key),
    recordingKey: lastChunk.key,
    totalSize,
    chunkCount: chunks.length,
  };
}

export default {
  r2Client,
  uploadFile,
  uploadVideo,
  uploadThumbnail,
  uploadAvatar,
  uploadLivestreamRecording,
  uploadMultipart,
  getPublicUrl,
  getSignedDownloadUrl,
  getSignedUploadUrl,
  deleteFile,
  fileExists,
  getFileMetadata,
  listFiles,
  validateFileType,
  validateFileSize,
  generateObjectKey,
  isValidSessionId,
  isSafeR2Key,
  createLivestreamSession,
  finalizeLivestreamSession,
  ALLOWED_VIDEO_TYPES,
  ALLOWED_IMAGE_TYPES,
  FILE_LIMITS,
  URL_EXPIRY,
  STORAGE_PATHS,
};
