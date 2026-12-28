/**
 * R2 Upload Controller
 * 
 * Handles file uploads to Cloudflare R2 with:
 * - Video upload with automatic multipart for large files
 * - Thumbnail upload
 * - Livestream chunk upload and finalization
 * - Presigned URL generation
 * - Prisma transaction safety for metadata storage
 * 
 * Security:
 * - File type validation
 * - File size validation per user tier
 * - User authentication verification
 * 
 * Performance:
 * - Async uploads with progress support
 * - Edge caching via R2 CDN
 * - Multipart upload for large files
 */

import prisma from '../lib/prisma.mjs';
import { isValidUuid } from '../lib/validation.ts';
import {
  uploadVideo,
  uploadThumbnail,
  uploadAvatar,
  uploadLivestreamRecording,
  getSignedUploadUrl,
  getSignedDownloadUrl,
  deleteFile,
  finalizeLivestreamSession,
  generateObjectKey,
  getPublicUrl,
  getFileMetadata,
  validateFileType,
  validateFileSize,
  isSafeR2Key,
  isValidSessionId,
  STORAGE_PATHS,
  FILE_LIMITS,
} from '../lib/r2.mjs';

function normalizeWildcardKey(rawKey) {
  if (Array.isArray(rawKey)) return rawKey.join('/');
  return typeof rawKey === 'string' ? rawKey : '';
}

function parseSafeDuration(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 86_400) return null;
  return Math.trunc(n);
}

function isOwnedStorageKey(key, userId) {
  if (!isSafeR2Key(key)) return false;
  return (
    key.startsWith(`${STORAGE_PATHS.VIDEOS}/${userId}/`) ||
    key.startsWith(`${STORAGE_PATHS.THUMBNAILS}/${userId}/`) ||
    key.startsWith(`${STORAGE_PATHS.AVATARS}/${userId}/`) ||
    key.startsWith(`${STORAGE_PATHS.LIVESTREAMS}/${userId}/`)
  );
}

async function getUserPremiumStatus(userId) {
  try {
    const user = await prisma.appUser.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        deletedAt: true,
        subscriptionStatus: true,
        videoSubscriptionStatus: true,
      },
    });
    if (!user || user.deletedAt) return { exists: false, isPremium: false, role: 'USER' };
    const isPremium = user.videoSubscriptionStatus === 'ACTIVE' || user.subscriptionStatus === 'ACTIVE';
    return { exists: true, isPremium, role: user.role || 'USER' };
  } catch (error) {
    console.error('[R2Controller] Error checking user status:', error);
    return { exists: false, isPremium: false, role: 'USER' };
  }
}

// ============================================================================
// VIDEO UPLOAD
// ============================================================================

/**
 * Upload a video file to R2
 * Supports both single file upload and combined video+thumbnail
 */
export const uploadVideoToR2 = async (req, res) => {
  const startTime = Date.now();
  
  // Get file(s) from request
  const videoFile = req.file || req.files?.video?.[0];
  const thumbnailFile = req.files?.thumbnail?.[0];
  
  if (!videoFile) {
    return res.status(400).json({
      success: false,
      error: 'NO_FILE',
      message: 'No video file provided',
    });
  }
  
  const { userId: bodyUserId, title, description, duration } = req.body;
  const authUserId = req.user?.id ? String(req.user.id).trim() : '';
  const requestedUserId = bodyUserId ? String(bodyUserId).trim() : '';
  const userId = authUserId || requestedUserId;

  if (!userId) {
    return res.status(401).json({
      success: false,
      error: 'AUTH_REQUIRED',
      message: 'Authentication is required',
    });
  }

  // Prevent cross-account uploads when client sends a conflicting userId.
  if (requestedUserId && authUserId && requestedUserId !== authUserId) {
    return res.status(403).json({
      success: false,
      error: 'USER_MISMATCH',
      message: 'Authenticated user does not match requested user',
    });
  }
  
  // Verify user exists and get premium status
  const { exists, isPremium } = await getUserPremiumStatus(userId);
  
  if (!exists) {
    return res.status(404).json({
      success: false,
      error: 'USER_NOT_FOUND',
      message: 'User not found',
    });
  }
  
  // Validate file size against user's limit
  const maxSize = isPremium 
    ? FILE_LIMITS.PREMIUM_VIDEO_MAX_SIZE 
    : FILE_LIMITS.FREE_VIDEO_MAX_SIZE;
  
  if (videoFile.size > maxSize) {
    const maxSizeMB = (maxSize / (1024 * 1024)).toFixed(0);
    return res.status(413).json({
      success: false,
      error: 'FILE_TOO_LARGE',
      message: `Video size exceeds ${maxSizeMB}MB limit`,
      maxSize,
      fileSize: videoFile.size,
      isPremium,
      upgradeRequired: !isPremium,
    });
  }
  
  try {
    // Upload video to R2
    console.log(`[R2Controller] Starting video upload: ${videoFile.originalname} (${(videoFile.size / 1024 / 1024).toFixed(2)}MB)`);
    
    const videoResult = await uploadVideo(
      videoFile.buffer,
      videoFile.originalname,
      videoFile.mimetype,
      userId,
      { isPremium }
    );
    
    console.log(`[R2Controller] Video uploaded to R2: ${videoResult.key}`);
    
    // Upload thumbnail if provided
    let thumbnailResult = null;
    if (thumbnailFile) {
      thumbnailResult = await uploadThumbnail(
        thumbnailFile.buffer,
        thumbnailFile.originalname,
        thumbnailFile.mimetype,
        userId
      );
      console.log(`[R2Controller] Thumbnail uploaded to R2: ${thumbnailResult.key}`);
    }
    
    // Create video record in database with transaction
    const video = await prisma.$transaction(async (tx) => {
      return tx.video.create({
        data: {
          title: title || videoFile.originalname,
          description: description || '',
          videoUrl: videoResult.url,
          thumbnail: thumbnailResult?.url || '',
          userId,
          duration: parseSafeDuration(duration),
          likes: 0,
          views: 0,
          commentsCount: 0,
          // R2 metadata
          r2VideoKey: videoResult.key,
          r2ThumbnailKey: thumbnailResult?.key || null,
          r2VideoEtag: videoResult.etag,
          r2ThumbnailEtag: thumbnailResult?.etag || null,
          videoMimeType: videoFile.mimetype,
          thumbnailMimeType: thumbnailFile?.mimetype || null,
          videoSizeBytes: BigInt(videoFile.size),
          thumbnailSizeBytes: thumbnailFile?.size || null,
          storageProvider: 'r2',
          isProcessed: true, // Mark as processed (no transcoding for now)
          processingStatus: 'completed',
        },
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              avatar: true,
            },
          },
        },
      });
    });
    
    const uploadTime = Date.now() - startTime;
    console.log(`[R2Controller] Video upload complete in ${uploadTime}ms`);
    
    // Return signed URLs instead of public URLs
    const [signedVideoUrl, signedThumbnailUrl] = await Promise.all([
      video.r2VideoKey
        ? getSignedDownloadUrl(video.r2VideoKey)
        : Promise.resolve(video.videoUrl),
      video.r2ThumbnailKey
        ? getSignedDownloadUrl(video.r2ThumbnailKey)
        : Promise.resolve(video.thumbnail),
    ]);

    res.status(201).json({
      success: true,
      message: 'Video uploaded successfully',
      video: {
        id: video.id,
        title: video.title,
        description: video.description,
        videoUrl: signedVideoUrl,
        thumbnail: signedThumbnailUrl,
        duration: video.duration,
        r2VideoKey: video.r2VideoKey,
        r2ThumbnailKey: video.r2ThumbnailKey,
        videoSizeBytes: Number(video.videoSizeBytes),
        createdAt: video.createdAt,
        user: video.user,
      },
      uploadTime,
    });
  } catch (error) {
    console.error('[R2Controller] Video upload error:', error);
    
    res.status(500).json({
      success: false,
      error: 'UPLOAD_FAILED',
      message: error.message || 'Failed to upload video',
    });
  }
};
// ============================================================================

/**
 * Upload a thumbnail image to R2
 * Can be standalone or associated with an existing video
 */
export const uploadThumbnailToR2 = async (req, res) => {
  const thumbnailFile = req.file;
  if (!thumbnailFile) {
    return res.status(400).json({ success: false, error: 'NO_FILE', message: 'No thumbnail file provided' });
  }
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ success: false, error: 'AUTH_REQUIRED', message: 'Authentication required' });
  }
  const { videoId } = req.body || {};
  const { exists, role } = await getUserPremiumStatus(userId);
  if (!exists) {
    return res.status(404).json({ success: false, error: 'USER_NOT_FOUND', message: 'User not found' });
  }
  if (videoId) {
    const video = await prisma.video.findUnique({ where: { id: videoId }, select: { userId: true } });
    if (!video) return res.status(404).json({ success: false, error: 'VIDEO_NOT_FOUND', message: 'Video not found' });
    if (video.userId !== userId && role !== 'ADMIN' && role !== 'MODERATOR') {
      return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'You do not own this video' });
    }
  }
  
  try {
    // Upload thumbnail to R2
    const result = await uploadThumbnail(
      thumbnailFile.buffer,
      thumbnailFile.originalname,
      thumbnailFile.mimetype,
      userId
    );
    
    console.log(`[R2Controller] Thumbnail uploaded: ${result.key}`);
    
    // If videoId provided, update the video record
    if (videoId) {
      await prisma.video.update({
        where: { id: videoId },
        data: {
          thumbnail: result.url,
          r2ThumbnailKey: result.key,
          r2ThumbnailEtag: result.etag,
          thumbnailMimeType: thumbnailFile.mimetype,
          thumbnailSizeBytes: thumbnailFile.size,
        },
      });
    }
    
    res.status(201).json({
      success: true,
      message: 'Thumbnail uploaded successfully',
      thumbnail: {
        url: result.url,
        key: result.key,
        size: result.size,
        mimeType: thumbnailFile.mimetype,
      },
    });
  } catch (error) {
    console.error('[R2Controller] Thumbnail upload error:', error);
    
    res.status(500).json({
      success: false,
      error: 'UPLOAD_FAILED',
      message: error.message || 'Failed to upload thumbnail',
    });
  }
};

export const getPresignedUploadUrl = async (req, res) => {
  const { fileName, mimeType, type = 'video', fileSize } = req.body || {};
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ success: false, error: 'AUTH_REQUIRED', message: 'Authentication required' });
  }
  if (!fileName || !mimeType) {
    return res.status(400).json({ success: false, error: 'MISSING_PARAMS', message: 'fileName and mimeType are required' });
  }
  
  // Verify user and get premium status
  const { exists, isPremium } = await getUserPremiumStatus(userId);
  
  if (!exists) {
    return res.status(404).json({
      success: false,
      error: 'USER_NOT_FOUND',
      message: 'User not found',
    });
  }
  
  // Validate file type
  const typeValidation = validateFileType(mimeType, type === 'video' ? 'video' : 'image');
  if (!typeValidation.valid) {
    return res.status(400).json({
      success: false,
      error: 'INVALID_FILE_TYPE',
      message: typeValidation.error,
    });
  }
  
  let parsedContentLength;
  if (fileSize !== undefined && fileSize !== null && fileSize !== '') {
    parsedContentLength = parseInt(fileSize, 10);
    if (!Number.isFinite(parsedContentLength) || parsedContentLength <= 0) {
      return res.status(400).json({
        success: false,
        error: 'INVALID_FILE_SIZE',
        message: 'fileSize must be a positive integer',
      });
    }
    const sizeValidation = validateFileSize(
      parsedContentLength,
      type === 'video' ? 'video' : 'thumbnail',
      isPremium
    );
    
    if (!sizeValidation.valid) {
      return res.status(413).json({
        success: false,
        error: 'FILE_TOO_LARGE',
        message: sizeValidation.error,
        maxSize: sizeValidation.maxSize,
        fileSize: parsedContentLength,
        isPremium,
        upgradeRequired: !isPremium && type === 'video',
      });
    }
  }
  
  try {
    const prefix = type === 'video' ? STORAGE_PATHS.VIDEOS : STORAGE_PATHS.THUMBNAILS;
    const key = generateObjectKey(prefix, fileName, userId);
    
    const { url } = await getSignedUploadUrl(
      key,
      mimeType,
      undefined,
      parsedContentLength ? { contentLength: parsedContentLength } : {},
    );
    
    res.json({
      success: true,
      uploadUrl: url,
      key,
      publicUrl: getPublicUrl(key),
      expiresIn: 900, // 15 minutes
    });
  } catch (error) {
    console.error('[R2Controller] Presigned URL error:', error);
    
    res.status(500).json({
      success: false,
      error: 'URL_GENERATION_FAILED',
      message: error.message || 'Failed to generate upload URL',
    });
  }
};

export const getPresignedDownloadUrl = async (req, res) => {
  const { key, expiresIn = 3600 } = req.body || {};
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ success: false, error: 'AUTH_REQUIRED', message: 'Authentication required' });
  }
  if (!key || !isSafeR2Key(key)) {
    return res.status(400).json({ success: false, error: 'INVALID_KEY', message: 'Valid object key is required' });
  }
  const safeExpiresIn = Math.min(Math.max(60, Math.trunc(Number(expiresIn) || 3600)), 86400);
  if (!isOwnedStorageKey(key, userId) && req.user?.role !== 'ADMIN' && req.user?.role !== 'MODERATOR') {
    const publicVideo = await prisma.video.findFirst({ where: { r2VideoKey: key }, select: { id: true } });
    const publicThumb = !publicVideo ? await prisma.video.findFirst({ where: { r2ThumbnailKey: key }, select: { id: true } }) : null;
    if (!publicVideo && !publicThumb) {
      return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Access denied for this object key' });
    }
  }
  try {
    const url = await getSignedDownloadUrl(key, safeExpiresIn);
    return res.json({ success: true, url, expiresIn: safeExpiresIn });
  } catch (error) {
    console.error('[R2Controller] Signed download URL error:', error);
    return res.status(500).json({ success: false, error: 'URL_GENERATION_FAILED', message: 'Failed to generate download URL' });
  }
};

export const finalizePresignedVideoUpload = async (req, res) => {
  const {
    r2VideoKey,
    videoMimeType,
    r2ThumbnailKey,
    thumbnailMimeType,
    title,
    description,
    duration,
  } = req.body;

  const userId = req.user?.id ? String(req.user.id).trim() : '';

  if (!userId) {
    return res.status(401).json({
      success: false,
      error: 'AUTH_REQUIRED',
      message: 'Authentication is required',
    });
  }

  if (!r2VideoKey || !isSafeR2Key(r2VideoKey) || !r2VideoKey.startsWith(`${STORAGE_PATHS.VIDEOS}/${userId}/`)) {
    return res.status(400).json({
      success: false,
      error: 'INVALID_KEY',
      message: 'Valid user-scoped r2VideoKey is required',
    });
  }

  const { exists, isPremium } = await getUserPremiumStatus(userId);
  if (!exists) {
    return res.status(404).json({
      success: false,
      error: 'USER_NOT_FOUND',
      message: 'User not found',
    });
  }

  try {
    // Idempotency: finalize may be retried by the client after a lost
    // response or from its offline queue. r2VideoKey is unique per presign,
    // so an existing record means THIS upload was already finalized —
    // return it instead of creating a duplicate Video.
    const existing = await prisma.video.findFirst({
      where: { r2VideoKey },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, avatar: true } },
      },
    });
    if (existing) {
      if (existing.userId !== userId) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN',
          message: 'This upload belongs to a different user',
        });
      }
      const [replayVideoUrl, replayThumbnailUrl] = await Promise.all([
        getSignedDownloadUrl(existing.r2VideoKey),
        existing.r2ThumbnailKey
          ? getSignedDownloadUrl(existing.r2ThumbnailKey)
          : Promise.resolve(existing.thumbnail),
      ]);
      console.log(`[R2Controller] Finalize replay — video already exists: ${existing.id}`);
      return res.status(200).json({
        success: true,
        message: 'Video already finalized',
        video: {
          id: existing.id,
          title: existing.title,
          description: existing.description,
          videoUrl: replayVideoUrl,
          thumbnail: replayThumbnailUrl,
          duration: existing.duration,
          r2VideoKey: existing.r2VideoKey,
          r2ThumbnailKey: existing.r2ThumbnailKey,
          videoSizeBytes: Number(existing.videoSizeBytes),
          createdAt: existing.createdAt,
          user: existing.user,
        },
      });
    }

    const videoMeta = await getFileMetadata(r2VideoKey);
    if (!videoMeta) {
      return res.status(404).json({
        success: false,
        error: 'FILE_NOT_FOUND',
        message: 'Video file not found in storage. Upload may have failed.',
      });
    }

    const sizeCheck = validateFileSize(videoMeta.size, 'video', isPremium);
    if (!sizeCheck.valid) {
      await deleteFile(r2VideoKey).catch(() => {});
      return res.status(413).json({ success: false, error: 'FILE_TOO_LARGE', message: sizeCheck.error });
    }
    const mimeCheck = validateFileType(videoMeta.mimeType, 'video');
    if (!mimeCheck.valid) {
      await deleteFile(r2VideoKey).catch(() => {});
      return res.status(400).json({ success: false, error: 'INVALID_FILE_TYPE', message: mimeCheck.error });
    }

    let thumbnailMeta = null;
    if (r2ThumbnailKey) {
      if (!isSafeR2Key(r2ThumbnailKey) || !r2ThumbnailKey.startsWith(`${STORAGE_PATHS.THUMBNAILS}/${userId}/`)) {
        return res.status(400).json({ success: false, error: 'INVALID_KEY', message: 'Invalid r2ThumbnailKey' });
      }
      thumbnailMeta = await getFileMetadata(r2ThumbnailKey);
      if (!thumbnailMeta) {
        console.warn(`[R2Controller] Thumbnail key ${r2ThumbnailKey} not found in R2, proceeding without`);
      }
    }

    // Create video record in database
    const video = await prisma.$transaction(async (tx) => {
      return tx.video.create({
        data: {
          title: title || 'Untitled Video',
          description: description || '',
          videoUrl: getPublicUrl(r2VideoKey),
          thumbnail: thumbnailMeta ? getPublicUrl(r2ThumbnailKey) : '',
          userId,
          duration: parseSafeDuration(duration),
          likes: 0,
          views: 0,
          commentsCount: 0,
          // R2 metadata
          r2VideoKey,
          r2ThumbnailKey: thumbnailMeta ? r2ThumbnailKey : null,
          r2VideoEtag: videoMeta.etag,
          r2ThumbnailEtag: thumbnailMeta?.etag || null,
          videoMimeType: videoMimeType || videoMeta.mimeType,
          thumbnailMimeType: thumbnailMeta ? (thumbnailMimeType || thumbnailMeta.mimeType) : null,
          videoSizeBytes: BigInt(videoMeta.size),
          thumbnailSizeBytes: thumbnailMeta?.size || null,
          storageProvider: 'r2',
          isProcessed: true,
          processingStatus: 'completed',
        },
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              avatar: true,
            },
          },
        },
      });
    });

    // Return signed URLs for immediate playback
    const [signedVideoUrl, signedThumbnailUrl] = await Promise.all([
      getSignedDownloadUrl(r2VideoKey),
      video.r2ThumbnailKey
        ? getSignedDownloadUrl(video.r2ThumbnailKey)
        : Promise.resolve(video.thumbnail),
    ]);

    console.log(`[R2Controller] Presigned video finalized: ${video.id}`);

    res.status(201).json({
      success: true,
      message: 'Video created successfully',
      video: {
        id: video.id,
        title: video.title,
        description: video.description,
        videoUrl: signedVideoUrl,
        thumbnail: signedThumbnailUrl,
        duration: video.duration,
        r2VideoKey: video.r2VideoKey,
        r2ThumbnailKey: video.r2ThumbnailKey,
        videoSizeBytes: Number(video.videoSizeBytes),
        createdAt: video.createdAt,
        user: video.user,
      },
    });
  } catch (error) {
    console.error('[R2Controller] Finalize presigned video error:', error);

    res.status(500).json({
      success: false,
      error: 'FINALIZE_FAILED',
      message: error.message || 'Failed to finalize video upload',
    });
  }
};

export const validateUploadRequest = async (req, res) => {
  const { userId: bodyUserId, fileSize, mimeType, type = 'video' } = req.body;
  const authUserId = req.user?.id ? String(req.user.id).trim() : '';
  const requestedUserId = bodyUserId ? String(bodyUserId).trim() : '';
  const userId = authUserId || requestedUserId;

  if (!userId || fileSize === undefined) {
    return res.status(400).json({
      success: false,
      error: 'MISSING_PARAMS',
      message: 'userId and fileSize are required',
    });
  }

  if (requestedUserId && authUserId && requestedUserId !== authUserId) {
    return res.status(403).json({
      success: false,
      valid: false,
      error: 'USER_MISMATCH',
      message: 'Authenticated user does not match requested user',
    });
  }
  
  // Verify user and get premium status
  const { exists, isPremium } = await getUserPremiumStatus(userId);
  
  if (!exists) {
    return res.status(404).json({
      success: false,
      error: 'USER_NOT_FOUND',
      message: 'User not found',
    });
  }
  
  // Validate file type if provided
  if (mimeType) {
    const typeValidation = validateFileType(mimeType, type === 'video' ? 'video' : 'image');
    if (!typeValidation.valid) {
      return res.status(400).json({
        success: false,
        valid: false,
        error: 'INVALID_FILE_TYPE',
        message: typeValidation.error,
      });
    }
  }
  
  // Validate file size
  const sizeValidation = validateFileSize(
    parseInt(fileSize, 10),
    type === 'video' ? 'video' : 'thumbnail',
    isPremium
  );
  
  if (!sizeValidation.valid) {
    return res.status(413).json({
      success: false,
      valid: false,
      error: 'FILE_TOO_LARGE',
      message: sizeValidation.error,
      maxSize: sizeValidation.maxSize,
      fileSize: parseInt(fileSize, 10),
      isPremium,
      upgradeRequired: !isPremium && type === 'video',
      premiumMaxSize: FILE_LIMITS.PREMIUM_VIDEO_MAX_SIZE,
    });
  }
  
  res.json({
    success: true,
    valid: true,
    message: 'Upload is allowed',
    maxSize: sizeValidation.maxSize,
    fileSize: parseInt(fileSize, 10),
    isPremium,
  });
};

export const uploadLivestreamChunk = async (req, res) => {
  const chunkFile = req.file;
  if (!chunkFile) {
    return res.status(400).json({ success: false, error: 'NO_FILE', message: 'No chunk data provided' });
  }
  const userId = req.user?.id;
  const { sessionId, chunkIndex } = req.body || {};
  if (!userId) return res.status(401).json({ success: false, error: 'AUTH_REQUIRED', message: 'Authentication required' });
  if (!sessionId || !isValidSessionId(sessionId)) {
    return res.status(400).json({ success: false, error: 'INVALID_SESSION_ID', message: 'Valid livestream session ID is required' });
  }
  const session = await prisma.livestream.findUnique({ where: { sessionId }, select: { userId: true } });
  if (!session) return res.status(404).json({ success: false, error: 'SESSION_NOT_FOUND', message: 'Livestream session not found' });
  if (session.userId !== userId && req.user?.role !== 'ADMIN') {
    return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'You do not own this livestream session' });
  }
  try {
    const parsedIndex = chunkIndex !== undefined ? parseInt(chunkIndex, 10) : 0;
    const result = await uploadLivestreamRecording(
      chunkFile.buffer,
      sessionId,
      Number.isInteger(parsedIndex) && parsedIndex >= 0 ? parsedIndex : null,
      chunkFile.mimetype || 'video/mp4',
    );
    await prisma.livestream.updateMany({
      where: { sessionId, userId: session.userId },
      data: { r2RecordingKey: result.key, recordingSizeBytes: { increment: BigInt(chunkFile.size) } },
    });
    return res.status(201).json({
      success: true,
      message: 'Chunk uploaded successfully',
      chunk: { key: result.key, size: result.size, chunkIndex: Number.isInteger(parsedIndex) ? parsedIndex : 0 },
    });
  } catch (error) {
    console.error('[R2Controller] Livestream chunk upload error:', error);
    return res.status(500).json({ success: false, error: 'UPLOAD_FAILED', message: 'Failed to upload chunk' });
  }
};

export const finalizeLivestreamRecording = async (req, res) => {
  const userId = req.user?.id;
  const { sessionId, title, description } = req.body || {};
  if (!userId) return res.status(401).json({ success: false, error: 'AUTH_REQUIRED', message: 'Authentication required' });
  if (!sessionId || !isValidSessionId(sessionId)) {
    return res.status(400).json({ success: false, error: 'INVALID_SESSION_ID', message: 'Valid sessionId is required' });
  }
  const existingSession = await prisma.livestream.findUnique({ where: { sessionId }, select: { userId: true } });
  if (!existingSession) {
    return res.status(404).json({ success: false, error: 'SESSION_NOT_FOUND', message: 'Livestream session not found' });
  }
  if (existingSession.userId !== userId && req.user?.role !== 'ADMIN') {
    return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'You do not own this livestream session' });
  }
  
  try {
    // Finalize the R2 session
    const result = await finalizeLivestreamSession(sessionId);
    const recordingKey = result.recordingKey || `${STORAGE_PATHS.LIVESTREAMS}/${sessionId}`;
    
    console.log(`[R2Controller] Livestream finalized: ${result.recordingUrl}`);
    
    // Update or create livestream record
    const livestream = await prisma.livestream.upsert({
      where: { sessionId },
      update: {
        status: 'ended',
        endedAt: new Date(),
        recordingUrl: result.recordingUrl,
        r2RecordingKey: recordingKey,
        recordingSizeBytes: BigInt(result.totalSize),
      },
      create: {
        sessionId,
        userId,
        title: title || 'Livestream Recording',
        description: description || '',
        status: 'ended',
        startedAt: new Date(),
        endedAt: new Date(),
        recordingUrl: result.recordingUrl,
        r2RecordingKey: recordingKey,
        recordingSizeBytes: BigInt(result.totalSize),
      },
    });
    
    // Optionally create a video record for the recording
    const video = await prisma.video.create({
      data: {
        title: title || `Livestream Recording - ${new Date().toLocaleDateString()}`,
        description: description || 'Recorded livestream',
        videoUrl: result.recordingUrl,
        thumbnail: '', // Generate thumbnail later
        userId,
        duration: livestream.durationSeconds || 0,
        r2VideoKey: recordingKey,
        videoSizeBytes: BigInt(result.totalSize),
        storageProvider: 'r2',
        isProcessed: true,
        processingStatus: 'completed',
      },
    });
    
    const signedRecordingUrl = video.r2VideoKey
      ? await getSignedDownloadUrl(video.r2VideoKey)
      : video.videoUrl;

    res.json({
      success: true,
      message: 'Livestream recording finalized',
      recording: {
        url: result.recordingUrl,
        totalSize: result.totalSize,
        chunkCount: result.chunkCount,
      },
      video: {
        id: video.id,
        title: video.title,
        videoUrl: signedRecordingUrl,
      },
    });
  } catch (error) {
    console.error('[R2Controller] Livestream finalization error:', error);
    
    res.status(500).json({
      success: false,
      error: 'FINALIZATION_FAILED',
      message: error.message || 'Failed to finalize livestream',
    });
  }
};

export const uploadAdMediaToR2 = async (req, res) => {
  const startTime = Date.now();
  const mediaFile = req.file;
  if (!mediaFile) {
    return res.status(400).json({ success: false, error: 'NO_FILE', message: 'No media file provided' });
  }
  const userId = req.user?.id;
  const { adId } = req.body || {};
  if (!userId) return res.status(401).json({ success: false, error: 'AUTH_REQUIRED', message: 'Authentication required' });
  const { exists, isPremium, role } = await getUserPremiumStatus(userId);
  if (!exists) return res.status(404).json({ success: false, error: 'USER_NOT_FOUND', message: 'User not found' });
  let mediaOwnerId = userId;
  if (adId) {
    if (!isValidUuid(adId)) {
      return res.status(400).json({ success: false, error: 'INVALID_AD_ID', message: 'Invalid adId' });
    }
    const ad = await prisma.ad.findUnique({ where: { id: adId }, select: { userId: true } });
    if (!ad) return res.status(404).json({ success: false, error: 'AD_NOT_FOUND', message: 'Ad not found' });
    if (ad.userId !== userId && role !== 'ADMIN' && role !== 'MODERATOR') {
      return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'You do not own this ad' });
    }
    mediaOwnerId = ad.userId;
  }

  // Determine if this is an image or video
  const isVideo = mediaFile.mimetype.startsWith('video/');
  const isImage = mediaFile.mimetype.startsWith('image/');

  if (!isVideo && !isImage) {
    return res.status(400).json({
      success: false,
      error: 'INVALID_FILE_TYPE',
      message: 'File must be an image or video',
    });
  }

  // Validate file size
  const maxSize = isVideo
    ? (isPremium ? FILE_LIMITS.PREMIUM_VIDEO_MAX_SIZE : FILE_LIMITS.FREE_VIDEO_MAX_SIZE)
    : FILE_LIMITS.THUMBNAIL_MAX_SIZE;

  if (mediaFile.size > maxSize) {
    const maxSizeMB = (maxSize / (1024 * 1024)).toFixed(0);
    return res.status(413).json({
      success: false,
      error: 'FILE_TOO_LARGE',
      message: `File size exceeds ${maxSizeMB}MB limit`,
      maxSize,
      fileSize: mediaFile.size,
      isPremium,
      upgradeRequired: !isPremium && isVideo,
    });
  }

  try {
    let result;

    console.log(`[R2Controller] Starting ad media upload: ${mediaFile.originalname} (${(mediaFile.size / 1024 / 1024).toFixed(2)}MB)`);

    if (isVideo) {
      // Upload video to R2
      result = await uploadVideo(
        mediaFile.buffer,
        mediaFile.originalname,
        mediaFile.mimetype,
        mediaOwnerId,
        { isPremium }
      );
    } else {
      // Upload image to R2
      result = await uploadThumbnail(
        mediaFile.buffer,
        mediaFile.originalname,
        mediaFile.mimetype,
        mediaOwnerId
      );
    }

    console.log(`[R2Controller] Ad media uploaded to R2: ${result.key}`);

    if (adId) {
      if (!isValidUuid(adId)) {
        return res.status(400).json({ success: false, error: 'INVALID_AD_ID', message: 'Invalid adId' });
      }
      const ad = await prisma.ad.findUnique({ where: { id: adId }, select: { id: true, userId: true } });
      if (!ad) {
        return res.status(404).json({ success: false, error: 'AD_NOT_FOUND', message: 'Ad not found' });
      }
      const isPrivileged = req.user?.role === 'ADMIN' || req.user?.role === 'MODERATOR';
      if (ad.userId !== userId && !isPrivileged) {
        return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'You do not own this ad' });
      }
      const updateData = isVideo
        ? { 
            videoUrl: result.url, 
            // R2 metadata for video
            r2VideoKey: result.key,
            r2VideoEtag: result.etag,
            videoMimeType: mediaFile.mimetype,
            videoSizeBytes: BigInt(mediaFile.size),
            storageProvider: 'r2',
          }
        : { 
            imageUrl: result.url,
            // R2 metadata for image
            r2ImageKey: result.key,
            r2ImageEtag: result.etag,
            imageMimeType: mediaFile.mimetype,
            imageSizeBytes: BigInt(mediaFile.size),
            storageProvider: 'r2',
          };

      await prisma.ad.update({
        where: { id: adId },
        data: updateData,
      });
    }

    const uploadTime = Date.now() - startTime;
    console.log(`[R2Controller] Ad media upload complete in ${uploadTime}ms`);

    res.status(201).json({
      success: true,
      message: 'Ad media uploaded successfully',
      media: {
        url: result.url,
        key: result.key,
        size: mediaFile.size,
        mimeType: mediaFile.mimetype,
        type: isVideo ? 'video' : 'image',
        etag: result.etag,
      },
      uploadTime,
    });
  } catch (error) {
    console.error('[R2Controller] Ad media upload error:', error);

    res.status(500).json({
      success: false,
      error: 'UPLOAD_FAILED',
      message: error.message || 'Failed to upload ad media',
    });
  }
};

export const deleteVideoFromR2 = async (req, res) => {
  const key = normalizeWildcardKey(req.params.key);
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ success: false, error: 'AUTH_REQUIRED', message: 'Authentication required' });
  }
  if (!key || !isSafeR2Key(key)) {
    return res.status(400).json({ success: false, error: 'INVALID_KEY', message: 'Valid object key is required' });
  }
  const isPrivileged = req.user?.role === 'ADMIN' || req.user?.role === 'MODERATOR';
  if (!isPrivileged && !isOwnedStorageKey(key, userId)) {
    return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'You can only delete your own files' });
  }
  try {
    await deleteFile(key);
    await prisma.video.updateMany({
      where: isPrivileged ? { r2VideoKey: key } : { r2VideoKey: key, userId },
      data: { videoUrl: '', r2VideoKey: null, processingStatus: 'deleted' },
    });
    return res.json({ success: true, message: 'File deleted successfully' });
  } catch (error) {
    console.error('[R2Controller] Delete error:', error);
    return res.status(500).json({ success: false, error: 'DELETE_FAILED', message: 'Failed to delete file' });
  }
};

export const uploadAvatarToR2 = async (req, res) => {
  const avatarFile = req.file;

  if (!avatarFile) {
    return res.status(400).json({
      success: false,
      error: 'NO_FILE',
      message: 'No avatar file provided',
    });
  }

  const userId = req.user.id;

  try {
    // Upload avatar to R2
    const result = await uploadAvatar(
      avatarFile.buffer,
      avatarFile.originalname,
      avatarFile.mimetype,
      userId
    );

    console.log(`[R2Controller] Avatar uploaded: ${result.key} for user ${userId}`);

    // Atomically update AppUser.avatar with the R2 public URL
    const updatedUser = await prisma.appUser.update({
      where: { id: userId },
      data: {
        avatar: result.url,
        updatedAt: new Date(),
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        avatar: true,
        points: true,
        role: true,
        subscriptionStatus: true,
        surveysubscriptionStatus: true,
        twoFactorEnabled: true,
        emailVerified: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    res.status(201).json({
      success: true,
      message: 'Avatar uploaded successfully',
      avatar: {
        url: result.url,
        key: result.key,
        size: result.size,
        mimeType: avatarFile.mimetype,
      },
      user: updatedUser,
    });
  } catch (error) {
    console.error('[R2Controller] Avatar upload error:', error);

    res.status(500).json({
      success: false,
      error: 'UPLOAD_FAILED',
      message: error.message || 'Failed to upload avatar',
    });
  }
};

export default {
  uploadVideoToR2,
  uploadThumbnailToR2,
  uploadAvatarToR2,
  getPresignedUploadUrl,
  getPresignedDownloadUrl,
  validateUploadRequest,
  uploadLivestreamChunk,
  finalizeLivestreamRecording,
  deleteVideoFromR2,
  uploadAdMediaToR2,
};
