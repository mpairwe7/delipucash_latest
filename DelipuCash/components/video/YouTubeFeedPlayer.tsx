import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import {
  YOUTUBE_EMBED_ORIGIN,
  buildYouTubePlayerHtml,
  parseYouTubeBridgeMessage,
} from '@/utils/youtube-utils';

export interface YouTubeFeedPlayerHandle {
  play: () => void;
  pause: () => void;
  seekTo: (seconds: number) => void;
  setMuted: (muted: boolean) => void;
  setVolume: (volume: number) => void;
  setPlaybackRate: (rate: number) => void;
  reload: () => void;
}

export interface YouTubeFeedPlayerProps {
  videoId: string;
  shouldMount: boolean;
  autoplay?: boolean;
  isMuted?: boolean;
  loop?: boolean;
  onReady?: (duration: number) => void;
  onPlayingChange?: (isPlaying: boolean) => void;
  onBufferingChange?: (isBuffering: boolean) => void;
  onProgress?: (currentTime: number, duration: number) => void;
  onEnded?: () => void;
  onError?: (code: number) => void;
  testID?: string;
}

const YT_STATE_ENDED = 0;
const YT_STATE_PLAYING = 1;
const YT_STATE_PAUSED = 2;
const YT_STATE_BUFFERING = 3;

interface MountedYouTubeWebViewProps {
  videoId: string;
  autoplay: boolean;
  isMuted: boolean;
  loop: boolean;
  onReady?: (duration: number) => void;
  onPlayingChange?: (isPlaying: boolean) => void;
  onBufferingChange?: (isBuffering: boolean) => void;
  onProgress?: (currentTime: number, duration: number) => void;
  onEnded?: () => void;
  onError?: (code: number) => void;
  testID: string;
}

const MountedYouTubeWebView = forwardRef<YouTubeFeedPlayerHandle, MountedYouTubeWebViewProps>(
  function MountedYouTubeWebView(
    {
      videoId,
      autoplay,
      isMuted,
      loop,
      onReady,
      onPlayingChange,
      onBufferingChange,
      onProgress,
      onEnded,
      onError,
      testID,
    },
    ref,
  ) {
    const webViewRef = useRef<WebView | null>(null);
    const [reloadKey, setReloadKey] = useState(0);
    const [initialConfig] = useState(() => ({ autoplay, isMuted }));
    const isBridgeReadyRef = useRef(false);
    const pendingCommandsRef = useRef<string[]>([]);

    const runOrQueue = useCallback((statement: string) => {
      if (!isBridgeReadyRef.current) {
        pendingCommandsRef.current.push(statement);
        return;
      }
      webViewRef.current?.injectJavaScript(`(function(){if(window.__ytBridge){${statement}}})();true;`);
    }, []);

    const flushPendingCommands = useCallback(() => {
      isBridgeReadyRef.current = true;
      const queued = pendingCommandsRef.current;
      pendingCommandsRef.current = [];
      if (queued.length === 0) return;
      webViewRef.current?.injectJavaScript(`(function(){if(window.__ytBridge){${queued.join('')}}})();true;`);
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        play: () => runOrQueue('window.__ytBridge.play();'),
        pause: () => runOrQueue('window.__ytBridge.pause();'),
        seekTo: (seconds: number) => {
          const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
          runOrQueue(`window.__ytBridge.seekTo(${safe});`);
        },
        setMuted: (muted: boolean) => runOrQueue(`window.__ytBridge.setMuted(${muted ? 'true' : 'false'});`),
        setVolume: (volume: number) => {
          const safe = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1;
          runOrQueue(`window.__ytBridge.setVolume(${safe});`);
        },
        setPlaybackRate: (rate: number) => {
          const safe = Number.isFinite(rate) ? Math.min(2, Math.max(0.25, rate)) : 1;
          runOrQueue(`window.__ytBridge.setPlaybackRate(${safe});`);
        },
        reload: () => {
          isBridgeReadyRef.current = false;
          pendingCommandsRef.current = [];
          setReloadKey((k) => k + 1);
        },
      }),
      [runOrQueue],
    );

    const html = useMemo(
      () =>
        buildYouTubePlayerHtml(videoId, {
          autoplay: initialConfig.autoplay,
          muted: initialConfig.isMuted,
          loop,
          origin: YOUTUBE_EMBED_ORIGIN,
        }),
      [videoId, loop, initialConfig.autoplay, initialConfig.isMuted],
    );

    useEffect(() => {
      if (Platform.OS === 'web') return;
      runOrQueue(`window.__ytBridge.setMuted(${isMuted ? 'true' : 'false'});`);
    }, [isMuted, runOrQueue]);

    const handleMessage = useCallback(
      (event: WebViewMessageEvent) => {
        const msg = parseYouTubeBridgeMessage(event.nativeEvent.data);
        if (!msg) return;

        switch (msg.type) {
          case 'ready':
            flushPendingCommands();
            onBufferingChange?.(false);
            onReady?.(msg.duration);
            break;
          case 'state':
            if (msg.state === YT_STATE_PLAYING) {
              onBufferingChange?.(false);
              onPlayingChange?.(true);
            } else if (msg.state === YT_STATE_BUFFERING) {
              onBufferingChange?.(true);
            } else if (msg.state === YT_STATE_PAUSED) {
              onBufferingChange?.(false);
              onPlayingChange?.(false);
            } else if (msg.state === YT_STATE_ENDED) {
              onBufferingChange?.(false);
              onPlayingChange?.(false);
              onEnded?.();
            }
            if (msg.duration > 0) {
              onProgress?.(msg.currentTime, msg.duration);
            }
            break;
          case 'progress':
            onProgress?.(msg.currentTime, msg.duration);
            break;
          case 'error':
            onBufferingChange?.(false);
            onPlayingChange?.(false);
            onError?.(msg.code);
            break;
        }
      },
      [flushPendingCommands, onReady, onPlayingChange, onBufferingChange, onProgress, onEnded, onError],
    );

    if (Platform.OS === 'web') {
      const embedUrl =
        `https://www.youtube.com/embed/${encodeURIComponent(videoId)}` +
        `?playsinline=1&rel=0&controls=1&autoplay=${autoplay ? 1 : 0}&mute=${isMuted ? 1 : 0}` +
        `${loop ? `&loop=1&playlist=${encodeURIComponent(videoId)}` : ''}`;
      return (
        <View style={styles.container} testID={testID}>
          {React.createElement('iframe', {
            src: embedUrl,
            title: `YouTube video ${videoId}`,
            style: { width: '100%', height: '100%', border: '0' },
            allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture',
            allowFullScreen: true,
          })}
        </View>
      );
    }

    return (
      <View style={styles.container} pointerEvents="none" testID={testID}>
        <WebView
          key={`${videoId}-${reloadKey}`}
          ref={webViewRef}
          source={{ html, baseUrl: YOUTUBE_EMBED_ORIGIN }}
          originWhitelist={['https://*', 'http://*']}
          javaScriptEnabled
          domStorageEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          allowsFullscreenVideo={false}
          scrollEnabled={false}
          bounces={false}
          overScrollMode="never"
          setSupportMultipleWindows={false}
          onMessage={handleMessage}
          onError={() => onError?.(-1)}
          onHttpError={() => onError?.(-2)}
          onRenderProcessGone={() => onError?.(-3)}
          onContentProcessDidTerminate={() => onError?.(-3)}
          style={styles.webView}
        />
      </View>
    );
  },
);

const YouTubeFeedPlayerInner = forwardRef<YouTubeFeedPlayerHandle, YouTubeFeedPlayerProps>(
  function YouTubeFeedPlayerInner(
    {
      videoId,
      shouldMount,
      autoplay = true,
      isMuted = true,
      loop = false,
      onReady,
      onPlayingChange,
      onBufferingChange,
      onProgress,
      onEnded,
      onError,
      testID = 'youtube-feed-player',
    },
    ref,
  ) {
    if (!shouldMount || !videoId) return null;

    return (
      <MountedYouTubeWebView
        ref={ref}
        videoId={videoId}
        autoplay={autoplay}
        isMuted={isMuted}
        loop={loop}
        onReady={onReady}
        onPlayingChange={onPlayingChange}
        onBufferingChange={onBufferingChange}
        onProgress={onProgress}
        onEnded={onEnded}
        onError={onError}
        testID={testID}
      />
    );
  },
);

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000000',
  },
  webView: {
    flex: 1,
    backgroundColor: '#000000',
  },
});

export const YouTubeFeedPlayer = memo(YouTubeFeedPlayerInner);
export default YouTubeFeedPlayer;
