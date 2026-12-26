import { escapeHtml, safeJsonForHtmlScript } from '../lib/jsonSafe.ts';
import { isProduction } from '../lib/env.ts';

const APP_NAME = 'DelipuCash';
const APP_SCHEME = (process.env.MOBILE_APP_SCHEME || 'delipucash').replace(/[^a-z0-9+.-]/gi, '');
const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL || 'support@delipucash.com';
const PLAY_STORE_URL = process.env.GOOGLE_PLAY_URL || 'https://play.google.com/store/apps/details?id=com.arolainc.DelipuCash';
const APP_STORE_URL = process.env.APP_STORE_URL || 'https://apps.apple.com/app/delipucash';

function applySensitiveHtmlHeaders(res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'",
  );
}

function getQueryStringParam(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 512 ? value.trim() : null;
}

export const resetPasswordRedirect = (req, res) => {
  applySensitiveHtmlHeaders(res);
  const token = getQueryStringParam(req.query.token);
  const email = getQueryStringParam(req.query.email);

  if (!token || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).send(generateErrorPage('Missing or invalid token or email parameter.', 'password reset'));
  }

  const deepLink = `${APP_SCHEME}://reset-password?token=${encodeURIComponent(token)}&email=${encodeURIComponent(email)}`;
  return res.send(generateRedirectPage({
    pageTitle: `Reset Password – ${APP_NAME}`,
    heading: 'Reset Your Password',
    expiryNote: 'This link expires in 30 minutes.',
    deepLink,
  }));
};

export const verifyLoginRedirect = (req, res) => {
  applySensitiveHtmlHeaders(res);
  const token = getQueryStringParam(req.query.token);
  const email = getQueryStringParam(req.query.email);

  if (!token || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).send(generateErrorPage('Missing or invalid token or email parameter.', 'login verification'));
  }

  const deepLink = `${APP_SCHEME}://verify-login?token=${encodeURIComponent(token)}&email=${encodeURIComponent(email)}`;
  return res.send(generateRedirectPage({
    pageTitle: `Verify Login – ${APP_NAME}`,
    heading: 'Verify Your Login',
    expiryNote: 'This link expires in 15 minutes.',
    deepLink,
  }));
};

export const inviteRedirect = (req, res) => {
  applySensitiveHtmlHeaders(res);
  const { code } = req.params;
  if (!code || !/^[A-Za-z0-9]{4,16}$/.test(code)) {
    return res.status(400).send(generateErrorPage('Invalid invite code.', 'invite'));
  }

  const upperCode = code.toUpperCase();
  const safeCode = escapeHtml(upperCode);
  const deepLink = `${APP_SCHEME}://invite/${encodeURIComponent(upperCode)}`;

  return res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Join ${APP_NAME} with code ${safeCode}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: linear-gradient(180deg, #1a1a2e 0%, #0f0f23 100%); color: #fff; min-height: 100vh; margin: 0; display: flex; align-items: center; justify-content: center; padding: 24px; }
    .card { background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); border-radius: 24px; padding: 32px; max-width: 420px; text-align: center; }
    h1 { font-size: 28px; margin-top: 0; }
    .code { display: inline-block; padding: 12px 20px; background: rgba(108,99,255,0.15); border: 1px solid rgba(108,99,255,0.4); border-radius: 12px; font-size: 28px; letter-spacing: 6px; font-weight: 700; margin: 16px 0; }
    .btn { display: block; padding: 14px 24px; background: #4D4DFF; color: #fff; text-decoration: none; border-radius: 12px; font-weight: 600; margin-top: 12px; }
    .btn.secondary { background: transparent; border: 1px solid rgba(255,255,255,0.2); }
    p { color: rgba(255,255,255,0.7); line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>You've been invited!</h1>
    <p>Earn real cash on ${APP_NAME} by answering questions, watching videos, and completing surveys. Sign up with this code:</p>
    <div class="code">${safeCode}</div>
    <p style="font-size:14px;">Both you and your friend get bonus points after your first successful withdrawal.</p>
    <a class="btn" href="${escapeHtml(deepLink)}">Open ${APP_NAME}</a>
    <a class="btn secondary" href="${escapeHtml(PLAY_STORE_URL)}">Get on Google Play</a>
    <a class="btn secondary" href="${escapeHtml(APP_STORE_URL)}">Get on App Store</a>
  </div>
  <script>
    setTimeout(function() { window.location.href = ${safeJsonForHtmlScript(deepLink)}; }, 100);
    try { localStorage.setItem('delipucash_referral_code', ${safeJsonForHtmlScript(upperCode)}); } catch (e) {}
  </script>
</body>
</html>`);
};

export const appleAppSiteAssociation = (_req, res) => {
  const teamId = process.env.APPLE_TEAM_ID;
  if (!teamId || teamId === 'YOUR_APPLE_TEAM_ID') {
    if (isProduction()) {
      return res.status(503).json({ error: 'APPLE_TEAM_ID is not configured' });
    }
  }
  res.setHeader('Content-Type', 'application/json');
  return res.json({
    applinks: {
      apps: [],
      details: [
        {
          appID: `${teamId || 'YOUR_APPLE_TEAM_ID'}.com.arolainc.DelipuCash`,
          paths: ['/reset-password*', '/verify-login*', '/video/*', '/invite/*'],
        },
      ],
    },
  });
};

export const androidAssetLinks = (_req, res) => {
  const fingerprint = process.env.ANDROID_SHA256_FINGERPRINT;
  if (!fingerprint || fingerprint.startsWith('00:00:')) {
    if (isProduction()) {
      return res.status(503).json({ error: 'ANDROID_SHA256_FINGERPRINT is not configured' });
    }
  }
  res.setHeader('Content-Type', 'application/json');
  return res.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'com.arolainc.DelipuCash',
        sha256_cert_fingerprints: [
          fingerprint || '00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00',
        ],
      },
    },
  ]);
};

function generateRedirectPage({ pageTitle, heading, expiryNote, deepLink }) {
  const safeEmail = escapeHtml(SUPPORT_EMAIL);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${escapeHtml(pageTitle)}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: linear-gradient(135deg, #f0f0ff 0%, #e8e0f7 100%); min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; }
    .card { background: #fff; border-radius: 16px; box-shadow: 0 8px 32px rgba(99, 102, 241, 0.12); max-width: 420px; width: 100%; overflow: hidden; }
    .header { background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%); padding: 32px 24px; text-align: center; }
    .header h1 { color: #fff; font-size: 22px; font-weight: 700; }
    .header p { color: rgba(255,255,255,0.85); font-size: 14px; margin-top: 8px; }
    .body { padding: 32px 24px; }
    .status-text { text-align: center; color: #6b7280; font-size: 15px; margin-bottom: 24px; line-height: 1.5; }
    .btn { display: block; width: 100%; padding: 14px; border: none; border-radius: 10px; font-size: 16px; font-weight: 600; text-align: center; text-decoration: none; margin-bottom: 12px; }
    .btn-primary { background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%); color: #fff; }
    .hidden { display: none; }
    .footer { text-align: center; padding: 16px 24px 24px; border-top: 1px solid #f3f4f6; }
    .footer p { color: #9ca3af; font-size: 12px; line-height: 1.5; }
    .footer a { color: #6366f1; text-decoration: none; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h1>${escapeHtml(heading)}</h1>
      <p>Opening ${APP_NAME} app…</p>
    </div>
    <div class="body">
      <div id="phase-loading">
        <p id="status-loading" class="status-text">Redirecting to the app…</p>
      </div>
      <div id="phase-fallback" class="hidden">
        <p id="status-fallback" class="status-text">If the app didn't open automatically, tap the button below:</p>
        <a href="${escapeHtml(deepLink)}" class="btn btn-primary">Open in ${APP_NAME} App</a>
      </div>
    </div>
    <div class="footer">
      <p>${escapeHtml(expiryNote)}<br>Need help? <a href="mailto:${safeEmail}">${safeEmail}</a></p>
    </div>
  </div>
  <script>
    (function() {
      var deepLink = ${safeJsonForHtmlScript(deepLink)};
      var fallback = document.getElementById('phase-fallback');
      var loading = document.getElementById('phase-loading');
      setTimeout(function() { window.location.href = deepLink; }, 300);
      setTimeout(function() { loading.classList.add('hidden'); fallback.classList.remove('hidden'); }, 2500);
      document.addEventListener('visibilitychange', function() { if (document.hidden) loading.classList.add('hidden'); });
    })();
  </script>
</body>
</html>`;
}

function generateErrorPage(message, flowLabel = 'link') {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Invalid Link – ${APP_NAME}</title>
  <style>body{font-family:sans-serif;background:#f4f4f5;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px;margin:0}.card{background:#fff;border-radius:16px;padding:40px 24px;max-width:400px;width:100%;text-align:center}h1{color:#ef4444;font-size:20px;margin-bottom:12px}p{color:#6b7280;font-size:15px;line-height:1.5}</style>
</head>
<body>
  <div class="card">
    <h1>Invalid Link</h1>
    <p>${escapeHtml(message)}</p>
    <p style="margin-top:16px">Please request a new ${escapeHtml(flowLabel)} from the ${APP_NAME} app.</p>
  </div>
</body>
</html>`;
}
