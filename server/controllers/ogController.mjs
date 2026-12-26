import prisma from '../lib/prisma.mjs';
import { getPublicUrl } from '../lib/r2.mjs';
import { escapeHtml, safeJsonForHtmlScript } from '../lib/jsonSafe.ts';
import { isSafeHttpUrl, isValidUuid } from '../lib/validation.ts';

const APP_NAME = 'DelipuCash';
const APP_SCHEME = (process.env.MOBILE_APP_SCHEME || 'delipucash').replace(/[^a-z0-9+.-]/gi, '');
const OG_BASE_URL = process.env.PUBLIC_SHARE_BASE_URL || process.env.FRONTEND_URL || 'https://delipucash-latest.vercel.app';
const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL || 'support@delipucash.com';
const FALLBACK_OG_IMAGE =
  process.env.OG_FALLBACK_IMAGE_URL ||
  (process.env.R2_PUBLIC_URL ? `${process.env.R2_PUBLIC_URL}/public/logo.png` : `${OG_BASE_URL}/public/logo.png`);
const GOOGLE_PLAY_URL = process.env.GOOGLE_PLAY_URL || 'https://play.google.com/store/apps/details?id=com.arolainc.DelipuCash';
const APP_STORE_URL = process.env.APP_STORE_URL || 'https://apps.apple.com/app/delipucash/id0000000000';

function applyHtmlSecurityHeaders(res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'",
  );
}

export const videoOgRedirect = async (req, res) => {
  const { id } = req.params;
  applyHtmlSecurityHeaders(res);

  if (!isValidUuid(id)) {
    return res.status(400).send(generateErrorPage('Invalid video link.'));
  }

  try {
    const video = await prisma.video.findUnique({
      where: { id },
      include: { user: { select: { firstName: true, lastName: true, avatar: true } } },
    });
    if (!video) {
      return res.status(404).send(generateErrorPage('This video is no longer available.'));
    }

    let thumbnailUrl = FALLBACK_OG_IMAGE;
    if (video.r2ThumbnailKey) {
      const candidate = getPublicUrl(video.r2ThumbnailKey);
      if (isSafeHttpUrl(candidate)) thumbnailUrl = candidate;
    } else if (video.thumbnail && isSafeHttpUrl(video.thumbnail)) {
      thumbnailUrl = video.thumbnail;
    }

    const rawTitle = video.title || 'Untitled Video';
    const rawDescription = video.description ? video.description.slice(0, 200) : `Watch and earn on ${APP_NAME}!`;
    const safeTitle = escapeHtml(rawTitle);
    const creatorName = video.user ? escapeHtml(`${video.user.firstName || ''} ${video.user.lastName || ''}`.trim()) : '';
    const pageUrl = `${OG_BASE_URL}/video/${encodeURIComponent(id)}`;
    const deepLink = `${APP_SCHEME}://video/${encodeURIComponent(id)}`;
    const ogTitle = `${safeTitle} | ${APP_NAME}`;
    const ogDescription = escapeHtml(
      video.description ? `${rawDescription} — Watch and earn on ${APP_NAME}!` : `Watch and earn on ${APP_NAME}!`,
    );

    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
    return res.send(
      generateVideoOgPage({
        ogTitle,
        ogDescription,
        rawTitle,
        rawDescription,
        thumbnailUrl,
        pageUrl,
        deepLink,
        safeTitle,
        creatorName,
        views: video.views || 0,
        likes: video.likes || 0,
        duration: video.duration || 0,
        createdAt: video.createdAt,
      }),
    );
  } catch (error) {
    console.error('[OG] Error generating video OG page:', error);
    return res.status(500).send(generateErrorPage('Something went wrong. Please try again.'));
  }
};

function formatCount(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function formatDuration(seconds) {
  if (!seconds || seconds <= 0) return '';
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function toIsoDuration(seconds) {
  if (!seconds || seconds <= 0) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  let iso = 'PT';
  if (h) iso += `${h}H`;
  if (m) iso += `${m}M`;
  if (s || (!h && !m)) iso += `${s}S`;
  return iso;
}

function buildJsonLd({ rawTitle, rawDescription, thumbnailUrl, views, likes, duration, createdAt }) {
  const obj = {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: rawTitle,
    description: rawDescription,
    thumbnailUrl,
    interactionStatistic: [
      { '@type': 'InteractionCounter', interactionType: { '@type': 'WatchAction' }, userInteractionCount: views },
      { '@type': 'InteractionCounter', interactionType: { '@type': 'LikeAction' }, userInteractionCount: likes },
    ],
  };
  if (createdAt) obj.uploadDate = new Date(createdAt).toISOString();
  const iso = toIsoDuration(duration);
  if (iso) obj.duration = iso;
  return safeJsonForHtmlScript(obj, 2);
}

function generateVideoOgPage({
  ogTitle,
  ogDescription,
  rawTitle,
  rawDescription,
  thumbnailUrl,
  pageUrl,
  deepLink,
  safeTitle,
  creatorName,
  views,
  likes,
  duration,
  createdAt,
}) {
  const durationStr = formatDuration(duration);
  const jsonLd = buildJsonLd({ rawTitle, rawDescription, thumbnailUrl, views, likes, duration, createdAt });
  const safeSupportEmail = escapeHtml(SUPPORT_EMAIL);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${ogTitle}</title>
  <link rel="canonical" href="${escapeHtml(pageUrl)}">
  <meta property="og:title" content="${ogTitle}">
  <meta property="og:description" content="${ogDescription}">
  <meta property="og:image" content="${escapeHtml(thumbnailUrl)}">
  <meta property="og:image:width" content="1280">
  <meta property="og:image:height" content="720">
  <meta property="og:image:alt" content="${ogDescription}">
  <meta property="og:type" content="video.other">
  <meta property="og:url" content="${escapeHtml(pageUrl)}">
  <meta property="og:site_name" content="${APP_NAME}">
  <meta property="og:locale" content="en_US">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${ogTitle}">
  <meta name="twitter:description" content="${ogDescription}">
  <meta name="twitter:image" content="${escapeHtml(thumbnailUrl)}">
  <script type="application/ld+json">${jsonLd}</script>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: linear-gradient(135deg, #0f0f1a 0%, #1a1a2e 100%); min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; color: #fff; }
    .card { background: #1e1e30; border-radius: 20px; max-width: 400px; width: 100%; overflow: hidden; border: 1px solid rgba(255,255,255,0.08); }
    .thumbnail-wrap { position: relative; width: 100%; aspect-ratio: 16/9; background: #000; overflow: hidden; }
    .thumbnail-wrap img { width: 100%; height: 100%; object-fit: cover; }
    .duration-badge { position: absolute; bottom: 8px; right: 8px; background: rgba(0,0,0,0.7); color: #fff; padding: 2px 8px; border-radius: 4px; font-size: 12px; font-weight: 600; }
    .content { padding: 20px; }
    .title { font-size: 18px; font-weight: 700; color: #fff; margin-bottom: 6px; }
    .creator { font-size: 14px; color: rgba(255,255,255,0.6); margin-bottom: 12px; }
    .stats { display: flex; gap: 16px; margin-bottom: 20px; font-size: 13px; color: rgba(255,255,255,0.5); }
    .btn { display: block; width: 100%; padding: 14px; border: none; border-radius: 12px; font-size: 16px; font-weight: 600; text-align: center; text-decoration: none; margin-bottom: 10px; }
    .btn-primary { background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%); color: #fff; }
    .btn-secondary { background: rgba(255,255,255,0.08); color: rgba(255,255,255,0.7); }
    .hidden { display: none; }
    .branding { text-align: center; padding: 16px 20px 20px; border-top: 1px solid rgba(255,255,255,0.06); color: rgba(255,255,255,0.35); font-size: 12px; }
    .branding a { color: #6366f1; text-decoration: none; }
  </style>
</head>
<body>
  <div class="card">
    <div class="thumbnail-wrap">
      <img src="${escapeHtml(thumbnailUrl)}" alt="${safeTitle}" loading="eager">
      ${durationStr ? `<span class="duration-badge">${escapeHtml(durationStr)}</span>` : ''}
    </div>
    <div class="content">
      <h1 class="title">${safeTitle}</h1>
      ${creatorName ? `<p class="creator">by ${creatorName}</p>` : ''}
      <div class="stats"><span>${formatCount(views)} views</span><span>${formatCount(likes)} likes</span></div>
      <div id="phase-loading"><p>Opening in ${APP_NAME} app&hellip;</p></div>
      <div id="phase-fallback" class="hidden">
        <a href="${escapeHtml(deepLink)}" class="btn btn-primary">Open in ${APP_NAME} App</a>
        <a id="store-link" href="${escapeHtml(GOOGLE_PLAY_URL)}" class="btn btn-secondary">Get the App</a>
      </div>
    </div>
    <div class="branding"><p>${APP_NAME} — Watch, engage &amp; earn.<br>Need help? <a href="mailto:${safeSupportEmail}">${safeSupportEmail}</a></p></div>
  </div>
  <script>
    (function() {
      var deepLink = ${safeJsonForHtmlScript(deepLink)};
      var fallback = document.getElementById('phase-fallback');
      var loading = document.getElementById('phase-loading');
      var storeLink = document.getElementById('store-link');
      if (/iPhone|iPad|iPod/i.test(navigator.userAgent || '')) {
        storeLink.href = ${safeJsonForHtmlScript(APP_STORE_URL)};
        storeLink.textContent = 'Get on App Store';
      } else {
        storeLink.textContent = 'Get on Google Play';
      }
      setTimeout(function() { window.location.href = deepLink; }, 300);
      setTimeout(function() { loading.classList.add('hidden'); fallback.classList.remove('hidden'); }, 2500);
      document.addEventListener('visibilitychange', function() { if (document.hidden) loading.classList.add('hidden'); });
    })();
  </script>
</body>
</html>`;
}

function generateErrorPage(message) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Video Not Found – ${APP_NAME}</title>
  <style>body{font-family:sans-serif;background:#0f0f1a;color:#fff;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px;margin:0}.card{background:#1e1e30;border-radius:20px;padding:40px 24px;max-width:400px;width:100%;text-align:center}h1{color:#ef4444;font-size:20px;margin-bottom:12px}p{color:rgba(255,255,255,0.6);font-size:15px}.btn{display:inline-block;margin-top:20px;padding:12px 24px;background:#6366f1;color:#fff;border-radius:10px;text-decoration:none}</style>
</head>
<body>
  <div class="card">
    <h1>Video Not Found</h1>
    <p>${escapeHtml(message)}</p>
    <a href="${escapeHtml(APP_SCHEME)}://" class="btn">Open ${APP_NAME}</a>
  </div>
</body>
</html>`;
}
