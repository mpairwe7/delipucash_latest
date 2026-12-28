import { randomUUID } from 'node:crypto';
import prisma from '../lib/prisma.mjs';
import { getSignedDownloadUrl, isSafeR2Key, STORAGE_PATHS, URL_EXPIRY } from '../lib/r2.mjs';
import { getStore, mediaCacheMaxMs } from '../lib/memoryCache.mjs';
import { serializeJsonSafe } from '../lib/jsonSafe.ts';
import { isSafeHttpUrl, isValidUuid } from '../lib/validation.ts';

// In-process cache for the public ad feed. The response is fully global (no
// per-user state), so it is safe to cache by query params. 5 min TTL — well
// under the signed-URL lifetime (DOWNLOAD_URL_EXPIRY = 24h).
const adsCache = getStore('ads', 200);
const ADS_TTL_MS = Math.min(5 * 60 * 1000, mediaCacheMaxMs(URL_EXPIRY.DOWNLOAD_URL_EXPIRY));

/**
 * Replace public R2 URLs with signed URLs for ad media.
 */
async function signAdUrls(ad) {
  const safeKey = (key) =>
    key && ad.userId && isOwnedAdStorageKey(key, ad.userId) ? key : null;
  const imageKey = safeKey(ad.r2ImageKey);
  const videoKey = safeKey(ad.r2VideoKey);
  const thumbKey = safeKey(ad.r2ThumbnailKey);
  const [imageUrl, videoUrl, thumbnailUrl] = await Promise.all([
    imageKey
      ? getSignedDownloadUrl(imageKey, URL_EXPIRY.DOWNLOAD_URL_EXPIRY)
      : Promise.resolve(ad.imageUrl),
    videoKey
      ? getSignedDownloadUrl(videoKey, URL_EXPIRY.DOWNLOAD_URL_EXPIRY)
      : Promise.resolve(ad.videoUrl),
    thumbKey
      ? getSignedDownloadUrl(thumbKey, URL_EXPIRY.DOWNLOAD_URL_EXPIRY)
      : Promise.resolve(ad.thumbnailUrl),
  ]);
  return { imageUrl, videoUrl, thumbnailUrl };
}

// ============================================================================
// HELPER: Serialize BigInt values for JSON response
// ============================================================================

const serializeBigInt = serializeJsonSafe;

// ============================================================================
// CONSTANTS - Industry Standard Ad Configuration
// ============================================================================

function isOwnedAdStorageKey(key, userId) {
  if (!isSafeR2Key(key)) return false;
  return (
    key.startsWith(`${STORAGE_PATHS.VIDEOS}/${userId}/`) ||
    key.startsWith(`${STORAGE_PATHS.THUMBNAILS}/${userId}/`) ||
    key.startsWith(`${STORAGE_PATHS.AVATARS}/${userId}/`) ||
    key.startsWith(`${STORAGE_PATHS.LIVESTREAMS}/${userId}/`)
  );
}

function parseStrictNumber(value, { allowNull = false, fallback } = {}) {
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
    if (fallback !== undefined) return { ok: true, value: fallback };
    if (allowNull) return { ok: true, value: null };
    return { ok: false };
  }
  if (typeof value === 'boolean' || Array.isArray(value)) return { ok: false };
  const n = Number(value);
  if (!Number.isFinite(n)) return { ok: false };
  return { ok: true, value: n };
}

function parseStrictNonNegInt(value, { allowNull = true } = {}) {
  const parsed = parseStrictNumber(value, { allowNull });
  if (!parsed.ok) return parsed;
  if (parsed.value === null) return parsed;
  if (!Number.isSafeInteger(parsed.value) || parsed.value < 0) return { ok: false };
  return parsed;
}

function isValidStringArray(arr) {
  return Array.isArray(arr) && arr.length <= 50 && arr.every((v) => typeof v === 'string' && v.length <= 100);
}

const MODERATION_REPLAY_WINDOW_MS = 5 * 60 * 1000;
const VALID_AD_TYPES = ['regular', 'featured', 'banner', 'compact'];
const VALID_PLACEMENTS = ['home', 'feed', 'survey', 'video', 'question', 'profile', 'explore', 'interstitial', 'native', 'rewarded', 'story'];
const VALID_PRICING_MODELS = ['cpm', 'cpc', 'cpa', 'flat'];
const VALID_CTA_TYPES = [
  'learn_more', 'shop_now', 'sign_up', 'download', 'watch_video', 'watch_more',
  'get_offer', 'book_now', 'contact_us', 'apply_now', 'subscribe', 'get_quote', 'none'
];
const VALID_GENDERS = ['all', 'male', 'female', 'other'];
const VALID_AGE_RANGES = ['13-17', '18-24', '25-34', '35-44', '45-54', '55-64', '65+'];

// Campaign fields a user may set via updateAd. Excludes status/isActive/amountSpent/
// counters/approval/ownership so an owner can't self-approve (bypassing moderation),
// reset their spend, or hijack another account's ad. Status changes go through the
// approve/reject/pause/resume endpoints only.
const UPDATABLE_AD_FIELDS = new Set([
  'title', 'description', 'headline', 'imageUrl', 'videoUrl', 'thumbnailUrl', 'targetUrl',
  'type', 'placement', 'sponsored', 'startDate', 'endDate', 'priority', 'frequency',
  'callToAction', 'pricingModel', 'totalBudget', 'bidAmount', 'dailyBudgetLimit',
  'targetAgeRanges', 'targetGender', 'targetLocations', 'targetInterests', 'enableRetargeting',
]);

/**
 * Prisma `where` fragment for an ad that may legitimately be served/charged right now:
 * active, approved, and within its (optional) start/end window. Used by the atomic
 * tracking guards so budget is never spent on a paused/expired/unapproved ad.
 */
const servableAdWhere = (now) => ({
  isActive: true,
  status: 'approved',
  AND: [
    { OR: [{ startDate: null }, { startDate: { lte: now } }] },
    { OR: [{ endDate: null }, { endDate: { gte: now } }] },
  ],
});

function isValidAdIdParam(adId) {
  return typeof adId === 'string' && adId.trim().length > 0 && adId.length <= 128;
}

/**
 * Load the ad named by req.params.adId and authorize the caller as its owner OR an
 * ADMIN/MODERATOR. Sends 400/404/403 and returns null on failure; returns the ad on success.
 */
async function loadOwnedAd(req, res) {
  if (!isValidAdIdParam(req.params.adId)) {
    res.status(400).json({ success: false, message: 'Invalid ad ID' });
    return null;
  }
  const ad = await prisma.ad.findUnique({ where: { id: req.params.adId } });
  if (!ad) {
    res.status(404).json({ success: false, message: 'Ad not found' });
    return null;
  }
  if (ad.userId !== req.user?.id) {
    const user = await prisma.appUser.findUnique({
      where: { id: req.user?.id },
      select: { role: true },
    });
    const role = user?.role || 'USER';
    if (role !== 'ADMIN' && role !== 'MODERATOR') {
      res.status(403).json({ success: false, message: 'Forbidden: you do not own this ad' });
      return null;
    }
  }
  return ad;
}

const startOfUtcDay = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/**
 * Attribution context for an ad event, taken from the request. NB: userId comes from the
 * verified token (softAuth), never from the body — a client must not be able to attribute
 * events to other users.
 */
function adEventContext(req) {
  const b = req.body || {};
  const str = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : null);
  const int = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : 0);
  return {
    eventId: str(b.eventId, 128),
    userId: req.user?.id || null,
    deviceId: str(b.deviceId, 128),
    sessionId: str(b.sessionId, 128),
    ipAddress: (req.ip || '').slice(0, 64) || null,
    userAgent: str(req.headers?.['user-agent'], 256),
    placement: str(b.placement, 64),
    viewable: b.wasVisible === true,
    viewDuration: int(b.duration, 0, 86_400_000),
    viewportPercentage: int(b.viewportPercentage, 0, 100),
  };
}

function eventRowData(eventModel, adId, ctx) {
  const base = {
    eventId: ctx.eventId,
    adId,
    userId: ctx.userId,
    deviceId: ctx.deviceId,
    sessionId: ctx.sessionId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    placement: ctx.placement,
  };
  if (eventModel === 'adImpression') {
    return { ...base, viewable: ctx.viewable, viewDuration: ctx.viewDuration, viewportPercentage: ctx.viewportPercentage };
  }
  return base;
}

/**
 * Mark an exhausted ad completed/inactive, clear adsCache, and return the rejection payload
 * when the atomic budget guard rejected the spend (count === 0).
 */
async function notServableOrExhausted(ad, cost) {
  if ((Number(ad.amountSpent) || 0) + cost > (Number(ad.totalBudget) || 0)) {
    await prisma.ad.updateMany({
      where: { id: ad.id, status: 'approved' },
      data: { status: 'completed', isActive: false },
    });
    adsCache.clear();
    return { ok: false, status: 200, message: 'Budget exhausted', budgetExhausted: true };
  }
  return { ok: false, status: 409, message: 'Ad not servable' };
}

/**
 * Atomically count an ad event and charge its budget — only if the ad is servable
 * (active/approved/in-window) and the charge keeps it within total AND daily budget. The
 * total-budget check and increment are a single `updateMany` (race-safe). When eventModel +
 * eventId are supplied, the count and a deduped event row are written in one transaction:
 * a duplicate eventId (client retry) is idempotent (counts once); the event rows also give
 * an audit trail + fraud signals. Returns { ok } or { ok:false, status, message }.
 */
async function recordBillableEvent(adId, { counterField, computeCost, eventModel = null }, eventCtx = {}) {
  const ad = await prisma.ad.findUnique({ where: { id: adId } });
  if (!ad) return { ok: false, status: 404, message: 'Ad not found' };

  const cost = computeCost(ad);
  const now = new Date();
  const today = startOfUtcDay(now);

  // Daily budget (best-effort; total budget is the atomic guard below). A new UTC day
  // resets the effective daily spend.
  const sameDay = ad.dailySpendDate && startOfUtcDay(new Date(ad.dailySpendDate)).getTime() === today.getTime();
  const effectiveDailySpend = sameDay ? (Number(ad.dailySpend) || 0) : 0;
  if (ad.dailyBudgetLimit != null && effectiveDailySpend + cost > Number(ad.dailyBudgetLimit)) {
    return { ok: false, status: 429, message: 'Daily budget reached' };
  }

  const guardWhere = {
    id: adId,
    ...servableAdWhere(now),
    amountSpent: { lte: (Number(ad.totalBudget) || 0) - cost },
  };
  const incrementData = {
    [counterField]: { increment: 1 },
    amountSpent: { increment: cost },
    dailySpend: sameDay ? { increment: cost } : cost,
    dailySpendDate: today,
    lastShown: now,
  };

  // Idempotent path: dedup via the unique eventId, count + log atomically.
  if (eventModel && eventCtx.eventId) {
    try {
      return await prisma.$transaction(async (tx) => {
        await tx[eventModel].create({ data: eventRowData(eventModel, adId, eventCtx) });
        const r = await tx.ad.updateMany({ where: guardWhere, data: incrementData });
        if (r.count === 0) { const e = new Error('guard'); e.guardRejected = true; throw e; }
        return { ok: true };
      });
    } catch (e) {
      if (e?.code === 'P2002') return { ok: true, duplicate: true }; // retry of an already-counted event
      if (e?.guardRejected) return notServableOrExhausted(ad, cost);
      throw e;
    }
  }

  // No idempotency key: count atomically, then best-effort log a (server-keyed) event row.
  const r = await prisma.ad.updateMany({ where: guardWhere, data: incrementData });
  if (r.count === 0) return notServableOrExhausted(ad, cost);
  if (eventModel) {
    try {
      await prisma[eventModel].create({ data: eventRowData(eventModel, adId, { ...eventCtx, eventId: randomUUID() }) });
    } catch { /* logging is best-effort — the counter is the source of truth */ }
  }
  return { ok: true };
}

// ============================================================================
// CREATE AD - Enhanced with industry-standard fields
// ============================================================================

export const createAd = async (req, res) => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Authentication required' });
      }
      const {
        title,
        description,
        headline,
        imageUrl,
        videoUrl,
        thumbnailUrl,
        targetUrl,
        type = 'regular',
        placement = 'feed',
        sponsored = false,
        isActive = true,
        startDate,
        endDate,
        callToAction = 'learn_more',
        pricingModel = 'cpm',
        totalBudget = 0,
        bidAmount = 0,
        dailyBudgetLimit,
        targetAgeRanges = ['18-24', '25-34'],
        targetGender = 'all',
        targetLocations = [],
        targetInterests = [],
        enableRetargeting = false,
        priority = 5,
        frequency,
        r2ImageKey,
        r2VideoKey,
        r2ThumbnailKey,
        r2ImageEtag,
        r2VideoEtag,
        r2ThumbnailEtag,
        imageMimeType,
        videoMimeType,
        thumbnailMimeType,
        imageSizeBytes,
        videoSizeBytes,
        thumbnailSizeBytes,
        storageProvider = 'r2',
      } = req.body || {};

      const trimmedTitle = typeof title === 'string' ? title.trim() : '';
      const trimmedDescription = typeof description === 'string' ? description.trim() : '';
      if (trimmedTitle.length < 3 || trimmedTitle.length > 200 || trimmedDescription.length < 10 || trimmedDescription.length > 2000) {
        return res.status(400).json({
          success: false,
          message: 'Title (3-200 chars) and description (10-2000 chars) are required',
        });
      }
      for (const [label, url] of [['imageUrl', imageUrl], ['videoUrl', videoUrl], ['thumbnailUrl', thumbnailUrl], ['targetUrl', targetUrl]]) {
        if (url && !isSafeHttpUrl(url)) {
          return res.status(400).json({ success: false, message: `${label} must be a valid http(s) URL` });
        }
      }
  
      // Media validation
      if (!imageUrl && !videoUrl) {
        return res.status(400).json({
          success: false,
          message: "Either imageUrl or videoUrl must be provided"
        });
      }
  
      // Ad type validation
      if (type && !VALID_AD_TYPES.includes(type)) {
        return res.status(400).json({ 
          success: false,
          message: `Invalid ad type. Must be one of: ${VALID_AD_TYPES.join(', ')}` 
        });
      }

      // Placement validation
      if (placement && !VALID_PLACEMENTS.includes(placement)) {
        return res.status(400).json({ 
          success: false,
          message: `Invalid placement. Must be one of: ${VALID_PLACEMENTS.join(', ')}` 
        });
      }

      // Pricing model validation
      if (pricingModel && !VALID_PRICING_MODELS.includes(pricingModel)) {
        return res.status(400).json({ 
          success: false,
          message: `Invalid pricing model. Must be one of: ${VALID_PRICING_MODELS.join(', ')}` 
        });
      }

      // CTA validation
      if (callToAction && !VALID_CTA_TYPES.includes(callToAction)) {
        return res.status(400).json({ 
          success: false,
          message: `Invalid call-to-action. Must be one of: ${VALID_CTA_TYPES.join(', ')}` 
        });
      }

      // Gender validation
      if (targetGender && !VALID_GENDERS.includes(targetGender)) {
        return res.status(400).json({ 
          success: false,
          message: `Invalid target gender. Must be one of: ${VALID_GENDERS.join(', ')}` 
        });
      }

      // Validate R2 storage keys (prevent arbitrary private object signing)
      for (const [label, key] of [
        ['r2ImageKey', r2ImageKey],
        ['r2VideoKey', r2VideoKey],
        ['r2ThumbnailKey', r2ThumbnailKey],
      ]) {
        if (key !== undefined && key !== null && key !== '') {
          if (typeof key !== 'string' || !isSafeR2Key(key)) {
            return res.status(400).json({ success: false, message: `Invalid ${label}` });
          }
          if (!isOwnedAdStorageKey(key, userId) && req.user?.role !== 'ADMIN') {
            return res.status(403).json({ success: false, code: 'FORBIDDEN', message: `You do not own ${label}` });
          }
        }
      }

      // Targeting array validation
      if (targetAgeRanges !== undefined && targetAgeRanges !== null) {
        if (!Array.isArray(targetAgeRanges)) {
          return res.status(400).json({ success: false, message: 'targetAgeRanges must be an array' });
        }
        const invalidAges = targetAgeRanges.filter(age => !VALID_AGE_RANGES.includes(age));
        if (invalidAges.length > 0) {
          return res.status(400).json({
            success: false,
            message: `Invalid age ranges: ${invalidAges.join(', ')}. Valid options: ${VALID_AGE_RANGES.join(', ')}`,
          });
        }
      }
      if (targetLocations !== undefined && targetLocations !== null && !isValidStringArray(targetLocations)) {
        return res.status(400).json({ success: false, message: 'targetLocations must be an array of up to 50 strings' });
      }
      if (targetInterests !== undefined && targetInterests !== null && !isValidStringArray(targetInterests)) {
        return res.status(400).json({ success: false, message: 'targetInterests must be an array of up to 50 strings' });
      }

      // Budget, priority, frequency, size & schedule validation
      const parsedTotalBudget = parseStrictNumber(totalBudget, { fallback: 0 });
      const parsedBidAmount = parseStrictNumber(bidAmount, { fallback: 0 });
      const parsedDailyLimit = parseStrictNumber(dailyBudgetLimit, { allowNull: true });
      if (
        !parsedTotalBudget.ok ||
        parsedTotalBudget.value < 0 ||
        !parsedBidAmount.ok ||
        parsedBidAmount.value < 0 ||
        !parsedDailyLimit.ok ||
        (parsedDailyLimit.value !== null && parsedDailyLimit.value < 0)
      ) {
        return res.status(400).json({
          success: false,
          message: 'Budget, bid amount, and daily budget limit must be finite non-negative numbers',
        });
      }
      if (parsedDailyLimit.value !== null && parsedDailyLimit.value > parsedTotalBudget.value) {
        return res.status(400).json({
          success: false,
          message: 'dailyBudgetLimit cannot exceed totalBudget',
        });
      }

      const parsedPriority = parseStrictNumber(priority, { fallback: 5 });
      if (!parsedPriority.ok || !Number.isInteger(parsedPriority.value) || parsedPriority.value < 1 || parsedPriority.value > 10) {
        return res.status(400).json({
          success: false,
          message: 'priority must be an integer between 1 and 10',
        });
      }

      const parsedFrequency = parseStrictNonNegInt(frequency);
      const parsedImageSize = parseStrictNonNegInt(imageSizeBytes);
      const parsedVideoSize = parseStrictNonNegInt(videoSizeBytes);
      const parsedThumbnailSize = parseStrictNonNegInt(thumbnailSizeBytes);
      if (!parsedFrequency.ok || !parsedImageSize.ok || !parsedVideoSize.ok || !parsedThumbnailSize.ok) {
        return res.status(400).json({
          success: false,
          message: 'frequency and media size fields must be non-negative integers',
        });
      }

      const parsedStartDate = startDate ? new Date(startDate) : null;
      const parsedEndDate = endDate ? new Date(endDate) : null;
      if (
        (parsedStartDate && Number.isNaN(parsedStartDate.getTime())) ||
        (parsedEndDate && Number.isNaN(parsedEndDate.getTime()))
      ) {
        return res.status(400).json({
          success: false,
          message: 'Start date and end date must be valid dates',
        });
      }
      if (parsedStartDate && parsedEndDate && parsedStartDate > parsedEndDate) {
        return res.status(400).json({
          success: false,
          message: 'End date must be after start date',
        });
      }

      const ad = await prisma.ad.create({
        data: {
          title: trimmedTitle,
          description: trimmedDescription,
          headline,
          imageUrl,
          videoUrl,
          thumbnailUrl,
          targetUrl,
          type,
          placement,
          sponsored: Boolean(sponsored),
          isActive: Boolean(isActive),
          startDate: parsedStartDate,
          endDate: parsedEndDate,
          userId,
          callToAction,
          pricingModel,
          totalBudget: parsedTotalBudget.value,
          bidAmount: parsedBidAmount.value,
          dailyBudgetLimit: parsedDailyLimit.value,
          amountSpent: 0,
          targetAgeRanges: targetAgeRanges || [],
          targetGender,
          targetLocations: targetLocations || [],
          targetInterests: targetInterests || [],
          enableRetargeting: Boolean(enableRetargeting),
          priority: parsedPriority.value,
          frequency: parsedFrequency.value,
          r2ImageKey: r2ImageKey || null,
          r2VideoKey: r2VideoKey || null,
          r2ThumbnailKey: r2ThumbnailKey || null,
          r2ImageEtag: r2ImageEtag || null,
          r2VideoEtag: r2VideoEtag || null,
          r2ThumbnailEtag: r2ThumbnailEtag || null,
          imageMimeType: imageMimeType || null,
          videoMimeType: videoMimeType || null,
          thumbnailMimeType: thumbnailMimeType || null,
          imageSizeBytes: parsedImageSize.value !== null ? BigInt(parsedImageSize.value) : null,
          videoSizeBytes: parsedVideoSize.value !== null ? BigInt(parsedVideoSize.value) : null,
          thumbnailSizeBytes: parsedThumbnailSize.value,
          storageProvider: storageProvider || 'r2',
          views: 0,
          clicks: 0,
          impressions: 0,
          conversions: 0,
          status: 'pending',
          createdAt: new Date(),
          updatedAt: new Date()
        }
      });

      // Calculate estimated reach for response
      const estimatedReach = calculateEstimatedReach({
        targetAgeRanges,
        targetGender,
        targetLocations,
        targetInterests,
        placement
      });
  
      adsCache.clear();
      res.status(201).json({
        success: true,
        message: "Ad campaign created successfully. Pending review.",
        data: serializeBigInt({
          ...ad,
          estimatedReach
        })
      });
    } catch (error) {
      console.error("Error creating ad:", error);
      res.status(500).json({ success: false, message: "Something went wrong" });
    }
  };

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Calculate estimated daily reach based on targeting parameters
 */
function calculateEstimatedReach({ targetAgeRanges, targetGender, targetLocations, targetInterests, placement }) {
  const baseReach = 10000;
  let multiplier = 1;
  
  // Fewer age ranges = more targeted = lower reach
  if (targetAgeRanges && Array.isArray(targetAgeRanges)) {
    multiplier *= Math.max(0.3, targetAgeRanges.length / VALID_AGE_RANGES.length);
  }
  
  // Gender targeting
  if (targetGender && targetGender !== "all") {
    multiplier *= 0.5;
  }
  
  // More interests = more targeted
  if (targetInterests && Array.isArray(targetInterests) && targetInterests.length > 0) {
    multiplier *= Math.max(0.4, 1 - (targetInterests.length * 0.08));
  }
  
  // Location targeting
  if (targetLocations && Array.isArray(targetLocations) && targetLocations.length > 0) {
    multiplier *= 0.7;
  }
  
  // Placement affects reach
  const placementMultipliers = {
    home: 1,
    feed: 0.9,
    survey: 0.5,
    video: 0.6,
    question: 0.7,
    profile: 0.4,
    explore: 0.8,
    interstitial: 0.3,
    native: 0.8,
    rewarded: 0.4,
    story: 0.6,
  };
  multiplier *= placementMultipliers[placement] || 1;
  
  return Math.round(baseReach * multiplier);
}

// ============================================================================
// GET ALL ADS - Enhanced with new fields
// ============================================================================

// Get all ads
export const getAllAds = async (req, res) => {
  try {
    const {
      type,
      placement,
      sponsored,
      userId,
      limit = 50,
      offset = 0
    } = req.query;

    const rawLimit = Number(limit);
    const rawOffset = Number(offset);
    const safeLimit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.trunc(rawLimit))) : 50;
    const safeOffset = Number.isFinite(rawOffset) ? Math.max(0, Math.trunc(rawOffset)) : 0;

    if (type !== undefined && type !== '' && !VALID_AD_TYPES.includes(type)) {
      return res.status(400).json({
        success: false,
        message: `Invalid ad type. Must be one of: ${VALID_AD_TYPES.join(', ')}`,
      });
    }
    if (placement !== undefined && placement !== '' && !VALID_PLACEMENTS.includes(placement)) {
      return res.status(400).json({
        success: false,
        message: `Invalid placement. Must be one of: ${VALID_PLACEMENTS.join(', ')}`,
      });
    }

    const safeType = typeof type === 'string' ? type : '';
    const safePlacement = typeof placement === 'string' ? placement : '';
    const safeSponsored = sponsored === 'true' || sponsored === 'false' ? sponsored : '';
    const safeUserId = typeof userId === 'string' ? userId : '';

    const cacheKey = `ads:${safeType}:${safePlacement}:${safeSponsored}:${safeUserId}:${safeLimit}:${safeOffset}`;
    const cachedPayload = adsCache.get(cacheKey);
    if (cachedPayload) return res.json(cachedPayload);

    const where = { ...servableAdWhere(new Date()) };
    if (safeType) where.type = safeType;
    if (safePlacement) where.placement = safePlacement;
    if (safeSponsored !== '') where.sponsored = safeSponsored === 'true';
    if (safeUserId) where.userId = safeUserId;

    const ads = await prisma.ad.findMany({
      where,
      orderBy: [
        { priority: 'desc' },
        { createdAt: 'desc' }
      ],
      take: safeLimit,
      skip: safeOffset,
      include: { user: { select: { firstName: true, lastName: true } } },
    });

    // Get total count for pagination
    const total = await prisma.ad.count({ where });

    // Format the data to match frontend expectations
    const formattedAds = await Promise.all(ads.map(async (ad) => {
      const signed = await signAdUrls(ad);
      return {
      id: ad.id,
      title: ad.title,
      description: ad.description,
      headline: ad.headline,
      imageUrl: signed.imageUrl,
      videoUrl: signed.videoUrl,
      thumbnailUrl: signed.thumbnailUrl,
      targetUrl: ad.targetUrl,
      type: ad.type,
      placement: ad.placement,
      sponsored: ad.sponsored,
      views: ad.views,
      clicks: ad.clicks,
      impressions: ad.impressions,
      conversions: ad.conversions,
      isActive: ad.isActive,
      startDate: ad.startDate?.toISOString() ?? null,
      endDate: ad.endDate?.toISOString() ?? null,
      createdAt: ad.createdAt.toISOString(),
      updatedAt: ad.updatedAt.toISOString(),
      userId: ad.userId,
      user: ad.user,
      priority: ad.priority,
      frequency: ad.frequency,
      callToAction: ad.callToAction,
      pricingModel: ad.pricingModel,
      totalBudget: ad.totalBudget,
      bidAmount: ad.bidAmount,
      dailyBudgetLimit: ad.dailyBudgetLimit,
      amountSpent: ad.amountSpent,
      targetAgeRanges: ad.targetAgeRanges,
      targetGender: ad.targetGender,
      targetLocations: ad.targetLocations,
      targetInterests: ad.targetInterests,
      enableRetargeting: ad.enableRetargeting,
      status: ad.status,
      rejectionReason: ad.rejectionReason,
      approvedAt: ad.approvedAt?.toISOString() ?? null,
      approvedBy: ad.approvedBy,
      lastShown: ad.lastShown?.toISOString() ?? null,
      // Calculate CTR
      ctr: ad.impressions > 0 ? ((ad.clicks / ad.impressions) * 100).toFixed(2) : 0,
      // Calculate spend efficiency
      costPerClick: ad.clicks > 0 ? (ad.amountSpent / ad.clicks).toFixed(2) : 0,
    };
    }));

    // Separate ads by type for backward compatibility
    const featuredAd = formattedAds.find(ad => ad.type === 'featured') || null;
    const bannerAd = formattedAds.find(ad => ad.type === 'banner') || null;
    const regularAds = formattedAds.filter(ad => ad.type === 'regular' || !ad.type);
   
    const payload = {
      success: true,
      data: {
        ads: regularAds,
        featuredAd,
        bannerAd,
        all: formattedAds,
      },
      pagination: {
        total,
        limit: safeLimit,
        offset: safeOffset,
        hasMore: safeOffset + safeLimit < total,
      }
    };
    adsCache.set(cacheKey, payload, ADS_TTL_MS);
    res.json(payload);
  } catch (error) {
    console.error("Error fetching ads:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
};

export const getAdsByUser = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!isValidUuid(userId)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }
    const isPrivileged = req.user?.role === 'ADMIN' || req.user?.role === 'MODERATOR';
    if (userId !== req.user?.id && !isPrivileged) {
      return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Forbidden' });
    }
    const { status, limit = 20, offset = 0 } = req.query;
    const safeLimit = Math.min(Math.max(1, Math.trunc(Number(limit) || 20)), 100);
    const safeOffset = Math.max(0, Math.trunc(Number(offset) || 0));
    
    const where = { userId };
    if (status) where.status = status;

    const ads = await prisma.ad.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: safeLimit,
      skip: safeOffset,
    });

    const total = await prisma.ad.count({ where });

    const signedAds = await Promise.all(
      ads.map(async (ad) => {
        const signed = await signAdUrls(ad);
        return {
          ...ad,
          ...signed,
          ctr: ad.impressions > 0 ? ((ad.clicks / ad.impressions) * 100).toFixed(2) : 0,
          costPerClick: ad.clicks > 0 ? (ad.amountSpent / ad.clicks).toFixed(2) : 0,
          budgetRemaining: ad.totalBudget - ad.amountSpent,
          budgetUtilization: ad.totalBudget > 0 ? ((ad.amountSpent / ad.totalBudget) * 100).toFixed(1) : 0,
        };
      }),
    );

    const formattedAds = serializeBigInt(signedAds);

    res.json({
      success: true,
      data: formattedAds,
      pagination: {
        total,
        limit: safeLimit,
        offset: safeOffset,
        hasMore: safeOffset + safeLimit < total,
      }
    });
  } catch (error) {
    console.error("Error fetching user ads:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
};

export const updateAd = async (req, res) => {
  try {
    // Only the ad's owner (or an admin/moderator) may update it.
    const ad = await loadOwnedAd(req, res);
    if (!ad) return;

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const updateData = {};
    for (const key of Object.keys(body)) {
      if (UPDATABLE_AD_FIELDS.has(key)) updateData[key] = body[key];
    }

    if (Object.prototype.hasOwnProperty.call(updateData, 'startDate')) {
      if (updateData.startDate === null || updateData.startDate === '') {
        updateData.startDate = null;
      } else if (typeof updateData.startDate !== 'string' && !(updateData.startDate instanceof Date)) {
        return res.status(400).json({ success: false, message: 'startDate must be a valid date' });
      } else {
        const d = new Date(updateData.startDate);
        if (Number.isNaN(d.getTime())) {
          return res.status(400).json({ success: false, message: 'startDate must be a valid date' });
        }
        updateData.startDate = d;
      }
    }
    if (Object.prototype.hasOwnProperty.call(updateData, 'endDate')) {
      if (updateData.endDate === null || updateData.endDate === '') {
        updateData.endDate = null;
      } else if (typeof updateData.endDate !== 'string' && !(updateData.endDate instanceof Date)) {
        return res.status(400).json({ success: false, message: 'endDate must be a valid date' });
      } else {
        const d = new Date(updateData.endDate);
        if (Number.isNaN(d.getTime())) {
          return res.status(400).json({ success: false, message: 'endDate must be a valid date' });
        }
        updateData.endDate = d;
      }
    }
    const effectiveStart = Object.prototype.hasOwnProperty.call(updateData, 'startDate')
      ? updateData.startDate
      : (ad.startDate ? new Date(ad.startDate) : null);
    const effectiveEnd = Object.prototype.hasOwnProperty.call(updateData, 'endDate')
      ? updateData.endDate
      : (ad.endDate ? new Date(ad.endDate) : null);
    if (effectiveStart && effectiveEnd && effectiveStart > effectiveEnd) {
      return res.status(400).json({ success: false, message: 'End date must be after start date' });
    }

    if (updateData.type !== undefined && !VALID_AD_TYPES.includes(updateData.type)) {
      return res.status(400).json({
        success: false,
        message: `Invalid ad type. Must be one of: ${VALID_AD_TYPES.join(', ')}`,
      });
    }
    if (updateData.placement !== undefined && !VALID_PLACEMENTS.includes(updateData.placement)) {
      return res.status(400).json({
        success: false,
        message: `Invalid placement. Must be one of: ${VALID_PLACEMENTS.join(', ')}`,
      });
    }
    if (updateData.pricingModel !== undefined && !VALID_PRICING_MODELS.includes(updateData.pricingModel)) {
      return res.status(400).json({
        success: false,
        message: `Invalid pricing model. Must be one of: ${VALID_PRICING_MODELS.join(', ')}`,
      });
    }
    if (updateData.callToAction !== undefined && !VALID_CTA_TYPES.includes(updateData.callToAction)) {
      return res.status(400).json({
        success: false,
        message: `Invalid call-to-action. Must be one of: ${VALID_CTA_TYPES.join(', ')}`,
      });
    }
    if (updateData.targetGender !== undefined && !VALID_GENDERS.includes(updateData.targetGender)) {
      return res.status(400).json({
        success: false,
        message: `Invalid target gender. Must be one of: ${VALID_GENDERS.join(', ')}`,
      });
    }
    if (updateData.targetAgeRanges !== undefined) {
      if (!Array.isArray(updateData.targetAgeRanges)) {
        return res.status(400).json({ success: false, message: 'targetAgeRanges must be an array' });
      }
      const invalidAges = updateData.targetAgeRanges.filter((age) => !VALID_AGE_RANGES.includes(age));
      if (invalidAges.length > 0) {
        return res.status(400).json({
          success: false,
          message: `Invalid age ranges: ${invalidAges.join(', ')}. Valid options: ${VALID_AGE_RANGES.join(', ')}`,
        });
      }
    }
    if (updateData.targetLocations !== undefined && !isValidStringArray(updateData.targetLocations)) {
      return res.status(400).json({ success: false, message: 'targetLocations must be an array of up to 50 strings' });
    }
    if (updateData.targetInterests !== undefined && !isValidStringArray(updateData.targetInterests)) {
      return res.status(400).json({ success: false, message: 'targetInterests must be an array of up to 50 strings' });
    }

    if (Object.prototype.hasOwnProperty.call(updateData, 'totalBudget')) {
      const parsed = parseStrictNumber(updateData.totalBudget, { allowNull: false });
      if (!parsed.ok || parsed.value < 0) {
        return res.status(400).json({ success: false, message: 'totalBudget must be a finite non-negative number' });
      }
      updateData.totalBudget = parsed.value;
    }
    if (Object.prototype.hasOwnProperty.call(updateData, 'bidAmount')) {
      const parsed = parseStrictNumber(updateData.bidAmount, { allowNull: false });
      if (!parsed.ok || parsed.value < 0) {
        return res.status(400).json({ success: false, message: 'bidAmount must be a finite non-negative number' });
      }
      updateData.bidAmount = parsed.value;
    }
    if (Object.prototype.hasOwnProperty.call(updateData, 'dailyBudgetLimit')) {
      const parsed = parseStrictNumber(updateData.dailyBudgetLimit, { allowNull: true });
      if (!parsed.ok || (parsed.value !== null && parsed.value < 0)) {
        return res.status(400).json({ success: false, message: 'dailyBudgetLimit must be a finite non-negative number or null' });
      }
      updateData.dailyBudgetLimit = parsed.value;
    }
    const budgetFieldsChanged =
      Object.prototype.hasOwnProperty.call(updateData, 'totalBudget') ||
      Object.prototype.hasOwnProperty.call(updateData, 'dailyBudgetLimit');
    if (budgetFieldsChanged) {
      const effectiveTotalBudget = Object.prototype.hasOwnProperty.call(updateData, 'totalBudget')
        ? updateData.totalBudget
        : Number(ad.totalBudget);
      const effectiveDailyLimit = Object.prototype.hasOwnProperty.call(updateData, 'dailyBudgetLimit')
        ? updateData.dailyBudgetLimit
        : (ad.dailyBudgetLimit !== null && ad.dailyBudgetLimit !== undefined ? Number(ad.dailyBudgetLimit) : null);
      if (effectiveDailyLimit !== null && Number.isFinite(effectiveTotalBudget) && effectiveDailyLimit > effectiveTotalBudget) {
        return res.status(400).json({ success: false, message: 'dailyBudgetLimit cannot exceed totalBudget' });
      }
    }
    if (Object.prototype.hasOwnProperty.call(updateData, 'priority')) {
      const parsed = parseStrictNumber(updateData.priority, { allowNull: false });
      if (!parsed.ok || !Number.isInteger(parsed.value) || parsed.value < 1 || parsed.value > 10) {
        return res.status(400).json({ success: false, message: 'priority must be an integer between 1 and 10' });
      }
      updateData.priority = parsed.value;
    }
    if (Object.prototype.hasOwnProperty.call(updateData, 'frequency')) {
      const parsed = parseStrictNonNegInt(updateData.frequency, { allowNull: true });
      if (!parsed.ok) {
        return res.status(400).json({ success: false, message: 'frequency must be a non-negative integer' });
      }
      updateData.frequency = parsed.value;
    }

    updateData.updatedAt = new Date();

    for (const [label, url] of [['imageUrl', updateData.imageUrl], ['videoUrl', updateData.videoUrl], ['thumbnailUrl', updateData.thumbnailUrl], ['targetUrl', updateData.targetUrl]]) {
      if (url && !isSafeHttpUrl(url)) {
        return res.status(400).json({ success: false, message: `${label} must be a valid http(s) URL` });
      }
    }

    const updatedAd = await prisma.ad.update({
      where: { id: ad.id },
      data: updateData
    });
    adsCache.clear();

    res.json({
      success: true,
      message: "Ad updated successfully",
      data: serializeBigInt(updatedAd)
    });
  } catch (error) {
    console.error("Error updating ad:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
};

export const approveAd = async (req, res) => {
  try {
    const { adId } = req.params;
    if (!isValidUuid(adId)) {
      return res.status(400).json({ success: false, message: 'Invalid ad ID' });
    }
    const rawExpected = req.body?.expectedUpdatedAt;
    let expectedDate = null;
    if (rawExpected !== undefined && rawExpected !== null && rawExpected !== '') {
      expectedDate = new Date(rawExpected);
      if (Number.isNaN(expectedDate.getTime())) {
        return res.status(400).json({ success: false, message: 'Invalid expectedUpdatedAt timestamp' });
      }
    }
    const existing = await prisma.ad.findUnique({
      where: { id: adId },
      select: { id: true, status: true, isActive: true, approvedAt: true, approvedBy: true, updatedAt: true },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Ad not found' });
    }
    if (
      existing.status === 'approved' &&
      existing.approvedBy === req.user.id &&
      existing.approvedAt &&
      Date.now() - new Date(existing.approvedAt).getTime() < MODERATION_REPLAY_WINDOW_MS
    ) {
      adsCache.clear();
      const ad = await prisma.ad.findUnique({ where: { id: adId } });
      return res.json({ success: true, message: 'Ad approved successfully', data: serializeBigInt(ad) });
    }
    const isEligible =
      existing.status === 'pending' || (existing.status === 'paused' && !existing.approvedAt);
    if (!isEligible) {
      return res.status(409).json({
        success: false,
        message: `Cannot approve ad with status "${existing.status}"`,
      });
    }
    if (
      expectedDate &&
      (!existing.updatedAt || new Date(existing.updatedAt).getTime() !== expectedDate.getTime())
    ) {
      return res.status(409).json({
        success: false,
        message: 'Ad was modified after you loaded it. Please refresh and review again.',
      });
    }
    const transition = await prisma.ad.updateMany({
      where: {
        id: adId,
        OR: [{ status: 'pending' }, { status: 'paused', approvedAt: null }],
        ...(expectedDate ? { updatedAt: expectedDate } : {}),
      },
      data: {
        status: 'approved',
        isActive: existing.isActive,
        approvedAt: new Date(),
        approvedBy: req.user.id,
        rejectionReason: null,
        updatedAt: new Date(),
      },
    });
    if (transition.count !== 1) {
      return res.status(409).json({ success: false, message: 'Ad status changed concurrently' });
    }
    adsCache.clear();
    const ad = await prisma.ad.findUnique({ where: { id: adId } });
    return res.json({ success: true, message: "Ad approved successfully", data: serializeBigInt(ad) });
  } catch (error) {
    console.error("Error approving ad:", error);
    return res.status(500).json({ success: false, message: "Something went wrong" });
  }
};

export const rejectAd = async (req, res) => {
  try {
    const { adId } = req.params;
    if (!isValidUuid(adId)) {
      return res.status(400).json({ success: false, message: 'Invalid ad ID' });
    }
    const trimmedReason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (trimmedReason.length < 3 || trimmedReason.length > 500) {
      return res.status(400).json({ success: false, message: 'Rejection reason must be between 3 and 500 characters' });
    }
    const existing = await prisma.ad.findUnique({
      where: { id: adId },
      select: { id: true, status: true, approvedAt: true, approvedBy: true, rejectionReason: true, updatedAt: true },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Ad not found' });
    }
    if (
      existing.status === 'rejected' &&
      existing.approvedBy === req.user.id &&
      existing.rejectionReason === trimmedReason &&
      existing.updatedAt &&
      Date.now() - new Date(existing.updatedAt).getTime() < MODERATION_REPLAY_WINDOW_MS
    ) {
      adsCache.clear();
      const ad = await prisma.ad.findUnique({ where: { id: adId } });
      return res.json({ success: true, message: 'Ad rejected', data: serializeBigInt(ad) });
    }
    const requirePending = req.body?.expectedStatus === 'pending';
    const isEligible = requirePending
      ? existing.status === 'pending' || (existing.status === 'paused' && !existing.approvedAt)
      : ['pending', 'approved', 'paused'].includes(existing.status);
    if (!isEligible) {
      return res.status(409).json({
        success: false,
        message: `Cannot reject ad with status "${existing.status}"`,
      });
    }
    const whereClause = requirePending
      ? { id: adId, OR: [{ status: 'pending' }, { status: 'paused', approvedAt: null }] }
      : { id: adId, status: { in: ['pending', 'approved', 'paused'] } };
    const transition = await prisma.ad.updateMany({
      where: whereClause,
      data: {
        status: 'rejected',
        rejectionReason: trimmedReason,
        isActive: false,
        approvedAt: null,
        approvedBy: req.user.id,
        updatedAt: new Date(),
      },
    });
    if (transition.count !== 1) {
      return res.status(409).json({ success: false, message: 'Ad status changed concurrently' });
    }
    adsCache.clear();
    const ad = await prisma.ad.findUnique({ where: { id: adId } });
    return res.json({ success: true, message: "Ad rejected", data: serializeBigInt(ad) });
  } catch (error) {
    console.error("Error rejecting ad:", error);
    return res.status(500).json({ success: false, message: "Something went wrong" });
  }
};

export const pauseAd = async (req, res) => {
  try {
    const owned = await loadOwnedAd(req, res);
    if (!owned) return;
    if (owned.status !== 'approved') {
      return res.status(400).json({
        success: false,
        message: 'Only approved ads can be paused.',
      });
    }
    const transition = await prisma.ad.updateMany({
      where: { id: owned.id, status: 'approved' },
      data: { status: 'paused', isActive: false, updatedAt: new Date() },
    });
    if (transition.count !== 1) {
      return res.status(409).json({ success: false, message: 'Ad status changed concurrently' });
    }
    const ad = await prisma.ad.findUnique({ where: { id: owned.id } });
    adsCache.clear();
    return res.json({ success: true, message: "Ad campaign paused", data: serializeBigInt(ad) });
  } catch (error) {
    console.error("Error pausing ad:", error);
    return res.status(500).json({ success: false, message: "Something went wrong" });
  }
};

export const resumeAd = async (req, res) => {
  try {
    const ad = await loadOwnedAd(req, res);
    if (!ad) return;
    const canResume =
      Boolean(ad.approvedAt) &&
      (ad.status === 'paused' || (ad.status === 'approved' && !ad.isActive));
    if (!canResume) {
      return res.status(400).json({
        success: false,
        message: 'Only previously approved paused or inactive ads can be resumed.',
      });
    }
    const transition = await prisma.ad.updateMany({
      where: {
        id: ad.id,
        approvedAt: { not: null },
        OR: [{ status: 'paused' }, { status: 'approved', isActive: false }],
      },
      data: { status: 'approved', isActive: true, updatedAt: new Date() },
    });
    if (transition.count !== 1) {
      return res.status(409).json({ success: false, message: 'Ad status changed concurrently' });
    }
    const updatedAd = await prisma.ad.findUnique({ where: { id: ad.id } });
    adsCache.clear();
    return res.json({ success: true, message: "Ad campaign resumed", data: serializeBigInt(updatedAd) });
  } catch (error) {
    console.error("Error resuming ad:", error);
    return res.status(500).json({ success: false, message: "Something went wrong" });
  }
};

export const getPendingAds = async (req, res) => {
  try {
    const rawLimit = Number(req.query.limit ?? 20);
    const rawOffset = Number(req.query.offset ?? 0);
    const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, Math.trunc(rawLimit))) : 20;
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.trunc(rawOffset)) : 0;
    const pendingWhere = { OR: [{ status: 'pending' }, { status: 'paused', approvedAt: null }] };

    const [ads, total] = await Promise.all([
      prisma.ad.findMany({
        where: pendingWhere,
        orderBy: { createdAt: 'asc' },
        take: limit,
        skip: offset,
        include: {
          user: {
            select: { firstName: true, lastName: true, email: true }
          }
        },
      }),
      prisma.ad.count({ where: pendingWhere }),
    ]);

    const signedAds = await Promise.all(
      ads.map(async (ad) => {
        const safeAd = {
          ...ad,
          r2ImageKey: ad.r2ImageKey && isOwnedAdStorageKey(ad.r2ImageKey, ad.userId) ? ad.r2ImageKey : null,
          r2VideoKey: ad.r2VideoKey && isOwnedAdStorageKey(ad.r2VideoKey, ad.userId) ? ad.r2VideoKey : null,
          r2ThumbnailKey:
            ad.r2ThumbnailKey && isOwnedAdStorageKey(ad.r2ThumbnailKey, ad.userId) ? ad.r2ThumbnailKey : null,
        };
        return { ...ad, ...(await signAdUrls(safeAd)) };
      })
    );

    return res.json({
      success: true,
      data: serializeBigInt(signedAds),
      pagination: {
        total,
        limit,
        offset,
        hasMore: offset + limit < total,
      }
    });
  } catch (error) {
    console.error("Error fetching pending ads:", error);
    return res.status(500).json({ success: false, message: "Something went wrong" });
  }
};

// Get ad analytics
export const getAdAnalytics = async (req, res) => {
  try {
    const ad = await loadOwnedAd(req, res);
    if (!ad) return;

    const analytics = {
      id: ad.id,
      title: ad.title,
      status: ad.status,
      // Performance metrics
      impressions: ad.impressions,
      views: ad.views,
      clicks: ad.clicks,
      conversions: ad.conversions,
      ctr: ad.impressions > 0 ? ((ad.clicks / ad.impressions) * 100).toFixed(2) : 0,
      conversionRate: ad.clicks > 0 ? ((ad.conversions / ad.clicks) * 100).toFixed(2) : 0,
      // Budget metrics
      totalBudget: ad.totalBudget,
      amountSpent: ad.amountSpent,
      budgetRemaining: ad.totalBudget - ad.amountSpent,
      budgetUtilization: ad.totalBudget > 0 ? ((ad.amountSpent / ad.totalBudget) * 100).toFixed(1) : 0,
      // Cost metrics
      costPerClick: ad.clicks > 0 ? (ad.amountSpent / ad.clicks).toFixed(2) : 0,
      costPerMille: ad.impressions > 0 ? ((ad.amountSpent / ad.impressions) * 1000).toFixed(2) : 0,
      costPerConversion: ad.conversions > 0 ? (ad.amountSpent / ad.conversions).toFixed(2) : 0,
      // Schedule
      startDate: ad.startDate,
      endDate: ad.endDate,
      daysRunning: ad.startDate ? Math.ceil((new Date() - new Date(ad.startDate)) / (1000 * 60 * 60 * 24)) : 0,
      // Targeting
      targetAgeRanges: ad.targetAgeRanges,
      targetGender: ad.targetGender,
      targetLocations: ad.targetLocations,
      targetInterests: ad.targetInterests,
    };

    res.json({
      success: true,
      data: analytics
    });
  } catch (error) {
    console.error("Error fetching ad analytics:", error);
    res.status(500).json({
      success: false,
      message: "Something went wrong"
    });
  }
};

// ============================================================================
// DELETE AD
// ============================================================================

// Delete an ad
export const deleteAd = async (req, res) => {
  try {
    const ad = await loadOwnedAd(req, res);
    if (!ad) return;
    await prisma.ad.delete({ where: { id: ad.id } });
    adsCache.clear();
    res.json({ success: true, message: "Ad deleted successfully" });
  } catch (error) {
    console.error("Error deleting ad:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
};

export const trackAdView = async (req, res) => {
  try {
    const { adId } = req.params;
    if (!isValidAdIdParam(adId)) {
      return res.status(400).json({ success: false, message: 'Invalid ad ID' });
    }
    const now = new Date();
    const result = await prisma.ad.updateMany({
      where: { id: adId, ...servableAdWhere(now) },
      data: { views: { increment: 1 }, lastShown: now }
    });
    if (result.count === 0) {
      return res.status(409).json({ success: false, message: "Ad not servable" });
    }
    res.json({ success: true, message: "View tracked" });
  } catch (error) {
    console.error("Error tracking ad view:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
};

export const trackAdImpression = async (req, res) => {
  try {
    const { adId } = req.params;
    if (!isValidAdIdParam(adId)) {
      return res.status(400).json({ success: false, message: 'Invalid ad ID' });
    }
    const outcome = await recordBillableEvent(adId, {
      counterField: 'impressions',
      computeCost: (ad) => (ad.pricingModel === 'cpm' ? (Number(ad.bidAmount) || 0) / 1000 : 0),
      eventModel: 'adImpression',
    }, adEventContext(req));
    if (!outcome.ok) {
      return res.status(outcome.status).json({ success: false, message: outcome.message });
    }
    res.json({ success: true, message: "Impression tracked", duplicate: outcome.duplicate ?? false });
  } catch (error) {
    console.error("Error tracking ad impression:", error);
    res.status(500).json({
      success: false,
      message: "Something went wrong"
    });
  }
};

// Track ad click (atomic, with CPC budget deduction)
export const trackAdClick = async (req, res) => {
  try {
    const { adId } = req.params;
    if (!isValidAdIdParam(adId)) {
      return res.status(400).json({ success: false, message: 'Invalid ad ID' });
    }
    const outcome = await recordBillableEvent(adId, {
      counterField: 'clicks',
      computeCost: (ad) => (ad.pricingModel === 'cpc' ? (Number(ad.bidAmount) || 0) : 0),
      eventModel: 'adClick',
    }, adEventContext(req));
    if (!outcome.ok) {
      return res.status(outcome.status).json({ success: false, message: outcome.message });
    }
    res.json({ success: true, message: "Click tracked", duplicate: outcome.duplicate ?? false });
  } catch (error) {
    console.error("Error tracking ad click:", error);
    res.status(500).json({
      success: false,
      message: "Something went wrong"
    });
  }
};

// Track conversion (atomic, with CPA budget deduction)
export const trackAdConversion = async (req, res) => {
  try {
    const { adId } = req.params;
    if (!isValidAdIdParam(adId)) {
      return res.status(400).json({ success: false, message: 'Invalid ad ID' });
    }
    const outcome = await recordBillableEvent(adId, {
      counterField: 'conversions',
      computeCost: (ad) => (ad.pricingModel === 'cpa' ? (Number(ad.bidAmount) || 0) : 0),
    });
    if (!outcome.ok) {
      return res.status(outcome.status).json({ success: false, message: outcome.message });
    }
    res.json({ success: true, message: "Conversion tracked" });
  } catch (error) {
    console.error("Error tracking conversion:", error);
    res.status(500).json({
      success: false,
      message: "Something went wrong"
    });
  }
};