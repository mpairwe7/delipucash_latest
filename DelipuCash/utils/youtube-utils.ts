export const YOUTUBE_EMBED_ORIGIN = 'https://delipucash-latest.vercel.app';

const YOUTUBE_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

function safeScriptJson(value: string): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function normalizeEmbedOrigin(origin?: string): string {
  if (!origin) return YOUTUBE_EMBED_ORIGIN;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
  } catch {
    return YOUTUBE_EMBED_ORIGIN;
  }
  return YOUTUBE_EMBED_ORIGIN;
}

export function extractYouTubeVideoId(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const candidate = segments[0] ?? '';
    return YOUTUBE_ID_PATTERN.test(candidate) ? candidate : null;
  }

  if (!YOUTUBE_HOSTS.has(host)) return null;

  if (segments[0] === 'shorts' || segments[0] === 'embed' || segments[0] === 'v') {
    const candidate = segments[1] ?? '';
    return YOUTUBE_ID_PATTERN.test(candidate) ? candidate : null;
  }

  if (host.includes('youtube-nocookie.com')) return null;

  const watchId = parsed.searchParams.get('v') ?? '';
  return YOUTUBE_ID_PATTERN.test(watchId) ? watchId : null;
}

export function isYouTubeUrl(url: string | null | undefined): boolean {
  return extractYouTubeVideoId(url) !== null;
}

export function getYouTubeThumbnailUrl(
  videoId: string,
  quality: 'hq' | 'mq' | 'sd' | 'maxres' = 'hq',
): string {
  const filenameMap = {
    mq: 'mqdefault.jpg',
    hq: 'hqdefault.jpg',
    sd: 'sddefault.jpg',
    maxres: 'maxresdefault.jpg',
  } as const;
  return `https://i.ytimg.com/vi/${videoId}/${filenameMap[quality]}`;
}

export function getYouTubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export interface YouTubePlayerHtmlOptions {
  autoplay?: boolean;
  muted?: boolean;
  loop?: boolean;
  origin?: string;
}

export type YouTubeBridgeMessage =
  | { type: 'ready'; duration: number }
  | { type: 'state'; state: number; duration: number; currentTime: number }
  | { type: 'progress'; currentTime: number; duration: number }
  | { type: 'error'; code: number };

export function parseYouTubeBridgeMessage(raw: string): YouTubeBridgeMessage | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || typeof data.type !== 'string') return null;
    if (data.type === 'ready') {
      return { type: 'ready', duration: Number.isFinite(data.duration) ? data.duration : 0 };
    }
    if (data.type === 'state' && Number.isFinite(data.state)) {
      return {
        type: 'state',
        state: data.state,
        duration: Number.isFinite(data.duration) ? data.duration : 0,
        currentTime: Number.isFinite(data.currentTime) ? data.currentTime : 0,
      };
    }
    if (data.type === 'progress') {
      return {
        type: 'progress',
        currentTime: Number.isFinite(data.currentTime) ? data.currentTime : 0,
        duration: Number.isFinite(data.duration) ? data.duration : 0,
      };
    }
    if (data.type === 'error' && Number.isFinite(data.code)) {
      return { type: 'error', code: data.code };
    }
    return null;
  } catch {
    return null;
  }
}

export function buildYouTubePlayerHtml(
  videoId: string,
  options: YouTubePlayerHtmlOptions = {},
): string {
  const safeId = YOUTUBE_ID_PATTERN.test(videoId) ? videoId : '';
  const origin = normalizeEmbedOrigin(options.origin);
  const autoplay = options.autoplay ? 1 : 0;
  const muted = options.muted ? 1 : 0;
  const loop = options.loop ? 1 : 0;

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #000000; overflow: hidden; }
  #player { position: fixed; inset: 0; width: 100%; height: 100%; border: 0; }
</style>
</head>
<body>
<div id="player"></div>
<script>
  (function () {
    var player = null;
    var ready = false;
    var desiredMuted = ${muted === 1 ? 'true' : 'false'};
    var desiredPlay = ${autoplay === 1 ? 'true' : 'false'};
    var desiredVolume = null;
    var pendingSeek = null;
    var progressTimer = null;

    function post(payload) {
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify(payload));
      }
    }

    function stopProgress() {
      if (progressTimer) {
        clearInterval(progressTimer);
        progressTimer = null;
      }
    }

    function startProgress() {
      stopProgress();
      progressTimer = setInterval(function () {
        if (!player || !ready) return;
        try {
          post({
            type: 'progress',
            currentTime: player.getCurrentTime() || 0,
            duration: player.getDuration() || 0
          });
        } catch (e) {}
      }, 250);
    }

    window.__ytBridge = {
      play: function () {
        desiredPlay = true;
        if (player && ready) { try { player.playVideo(); } catch (e) {} }
      },
      pause: function () {
        desiredPlay = false;
        if (player && ready) { try { player.pauseVideo(); } catch (e) {} }
      },
      setMuted: function (m) {
        desiredMuted = !!m;
        if (player && ready) {
          try { m ? player.mute() : player.unMute(); } catch (e) {}
        }
      },
      setVolume: function (vol) {
        var clamped = Math.max(0, Math.min(100, Math.round((Number(vol) || 0) * 100)));
        desiredVolume = clamped;
        desiredMuted = clamped === 0;
        if (player && ready) {
          try {
            if (clamped === 0) {
              player.setVolume(0);
              player.mute();
            } else {
              player.unMute();
              player.setVolume(clamped);
            }
          } catch (e) {}
        }
      },
      seekTo: function (sec) {
        var target = Math.max(0, Number(sec) || 0);
        if (player && ready) {
          try { player.seekTo(target, true); } catch (e) {}
        } else {
          pendingSeek = target;
        }
      },
      setPlaybackRate: function (rate) {
        if (player && ready) {
          try { player.setPlaybackRate(Number(rate) || 1); } catch (e) {}
        }
      }
    };

    window.onYouTubeIframeAPIReady = function () {
      player = new YT.Player('player', {
        width: '100%',
        height: '100%',
        videoId: ${safeScriptJson(safeId)},
        playerVars: {
          autoplay: ${autoplay},
          mute: ${muted},
          loop: ${loop},
          ${loop === 1 ? `playlist: ${safeScriptJson(safeId)},` : ''}
          playsinline: 1,
          controls: 0,
          rel: 0,
          modestbranding: 1,
          iv_load_policy: 3,
          fs: 0,
          disablekb: 1,
          enablejsapi: 1,
          origin: ${safeScriptJson(origin)}
        },
        events: {
          onReady: function () {
            ready = true;
            try {
              if (desiredVolume !== null) {
                if (desiredVolume === 0) {
                  player.setVolume(0);
                  player.mute();
                } else {
                  player.unMute();
                  player.setVolume(desiredVolume);
                }
              } else {
                desiredMuted ? player.mute() : player.unMute();
              }
              if (pendingSeek !== null) {
                player.seekTo(pendingSeek, true);
                pendingSeek = null;
              }
              if (desiredPlay) player.playVideo();
              post({ type: 'ready', duration: player.getDuration() || 0 });
            } catch (e) {
              post({ type: 'ready', duration: 0 });
            }
          },
          onStateChange: function (event) {
            var state = event.data;
            if (state === 1) startProgress();
            else stopProgress();
            try {
              post({
                type: 'state',
                state: state,
                currentTime: player.getCurrentTime() || 0,
                duration: player.getDuration() || 0
              });
            } catch (e) {
              post({ type: 'state', state: state, currentTime: 0, duration: 0 });
            }
          },
          onError: function (event) {
            stopProgress();
            post({ type: 'error', code: Number(event && event.data) || -1 });
          }
        }
      });
    };

    var tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    tag.onerror = function () { post({ type: 'error', code: -100 }); };
    var first = document.getElementsByTagName('script')[0];
    first.parentNode.insertBefore(tag, first);
  })();
</script>
</body>
</html>`;
}
