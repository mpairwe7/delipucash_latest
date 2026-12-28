import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils';
import {
  extractYouTubeVideoId,
  isYouTubeUrl,
  getYouTubeThumbnailUrl,
  getYouTubeWatchUrl,
  buildYouTubePlayerHtml,
  parseYouTubeBridgeMessage,
  YOUTUBE_EMBED_ORIGIN,
} from '@/utils/youtube-utils';
import { getYouTubeThumbnail } from '@/utils/thumbnail-utils';
import { extractVideoId } from '@/utils/video-utils';
import { blendFeed } from '@/utils/feedBlender';
import {
  BOTTOM_INFO_CLEARANCE,
  computeSideActionsLayout,
} from '@/components/video/sideActionsLayout';
import { YouTubeFeedPlayer } from '@/components/video/YouTubeFeedPlayer';
import { VerticalVideoFeed } from '@/components/video/VerticalVideoFeed';
import { VideoGridFeed } from '@/components/video/VideoGridFeed';
import { useVideoFeedStore } from '@/store/VideoFeedStore';
import type { Video } from '@/types';

jest.mock('react-native-webview', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    WebView: ReactActual.forwardRef((props: Record<string, unknown>, _ref: unknown) =>
      ReactActual.createElement(View, { testID: 'mock-webview', ...props }),
    ),
  };
});

jest.mock('expo-video', () => ({
  useVideoPlayer: () => ({
    loop: false,
    muted: true,
    volume: 0,
    duration: 42,
    currentTime: 0,
    play: jest.fn(),
    pause: jest.fn(),
    replaceAsync: jest.fn(async () => undefined),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  }),
  VideoView: 'VideoView',
}));

jest.mock('expo-image', () => ({
  Image: 'ExpoImage',
}));

jest.mock('@/services/videoHooks', () => ({
  useFollowStatus: () => ({ data: { isFollowing: false } }),
  useFollowCreator: () => ({ mutate: jest.fn(), isPending: false }),
  useUnfollowCreator: () => ({ mutate: jest.fn(), isPending: false }),
}));

jest.mock('@/components/ui/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));

const makeVideo = (id: string, overrides: Partial<Video> = {}): Video => ({
  id,
  title: `Video ${id}`,
  description: 'Sample description',
  videoUrl: 'https://www.youtube.com/watch?v=XJwn-VYxWek',
  thumbnail: 'https://i.ytimg.com/vi/XJwn-VYxWek/hqdefault.jpg',
  userId: 'creator-1',
  likes: 10,
  views: 200,
  commentsCount: 2,
  duration: 42,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  isLiked: false,
  isBookmarked: false,
  comments: [],
  user: {
    id: 'creator-1',
    firstName: 'Nimukama',
    lastName: 'Mixed Farm',
    avatar: null,
  } as Video['user'],
  ...overrides,
});

const renderWithTheme = (ui: React.ReactElement) =>
  renderWithProviders(ui);

describe('youtube-utils', () => {
  it('extracts 11-character IDs across watch, shorts, youtu.be, embed, nocookie, and mobile URLs', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=XJwn-VYxWek')).toBe('XJwn-VYxWek');
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?feature=share&v=mueXKoRQszE&t=5')).toBe('mueXKoRQszE');
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/v0eVk90kwWg')).toBe('v0eVk90kwWg');
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/tpOqkE5lQ3s?si=abc')).toBe('tpOqkE5lQ3s');
    expect(extractYouTubeVideoId('https://youtu.be/9N1fetvMKDM?t=10')).toBe('9N1fetvMKDM');
    expect(extractYouTubeVideoId('https://www.youtube.com/embed/SDyGM7eMAEg')).toBe('SDyGM7eMAEg');
    expect(extractYouTubeVideoId('https://www.youtube-nocookie.com/embed/RrNUBgK3j6I')).toBe('RrNUBgK3j6I');
    expect(extractYouTubeVideoId('https://m.youtube.com/watch?v=cdQv6aW1pck')).toBe('cdQv6aW1pck');
  });

  it('rejects non-YouTube URLs, spoofed hosts, and malformed IDs', () => {
    expect(extractYouTubeVideoId('https://example.com/video.mp4')).toBeNull();
    expect(extractYouTubeVideoId('https://notyoutube.com/shorts/v0eVk90kwWg')).toBeNull();
    expect(extractYouTubeVideoId('https://evil.example/?next=https://youtube.com/shorts/v0eVk90kwWg')).toBeNull();
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/bad')).toBeNull();
    expect(extractYouTubeVideoId('')).toBeNull();
    expect(extractYouTubeVideoId(null)).toBeNull();
    expect(isYouTubeUrl('https://www.youtube.com/shorts/v0eVk90kwWg')).toBe(true);
    expect(isYouTubeUrl('https://cdn.example.com/a.mp4')).toBe(false);
  });

  it('reuses shorts-aware extraction in thumbnail-utils and video-utils', () => {
    expect(getYouTubeThumbnail('https://www.youtube.com/shorts/v0eVk90kwWg')).toBe(
      getYouTubeThumbnailUrl('v0eVk90kwWg', 'hq'),
    );
    expect(extractVideoId('https://www.youtube.com/shorts/tpOqkE5lQ3s')).toEqual({
      platform: 'youtube',
      id: 'tpOqkE5lQ3s',
    });
    expect(getYouTubeWatchUrl('XJwn-VYxWek')).toBe('https://www.youtube.com/watch?v=XJwn-VYxWek');
  });

  it('builds safe iframe HTML, escapes unsafe origin strings, and parses bridge messages', () => {
    const html = buildYouTubePlayerHtml('XJwn-VYxWek', {
      autoplay: true,
      muted: true,
      loop: false,
      origin: YOUTUBE_EMBED_ORIGIN,
    });
    expect(html).toContain('enablejsapi: 1');
    expect(html).toContain('playsinline: 1');
    expect(html).toContain(YOUTUBE_EMBED_ORIGIN);
    expect(html).toContain('"XJwn-VYxWek"');

    const unsafeOriginHtml = buildYouTubePlayerHtml('XJwn-VYxWek', {
      origin: 'https://evil.example/</script><script>alert(1)</script>',
    });
    expect(unsafeOriginHtml).not.toContain('</script><script>alert(1)');
    expect(unsafeOriginHtml).toContain('https://evil.example');

    expect(parseYouTubeBridgeMessage('{"type":"ready","duration":42}')).toEqual({
      type: 'ready',
      duration: 42,
    });
    expect(
      parseYouTubeBridgeMessage('{"type":"state","state":1,"currentTime":5,"duration":42}'),
    ).toEqual({
      type: 'state',
      state: 1,
      currentTime: 5,
      duration: 42,
    });
    expect(parseYouTubeBridgeMessage('{"type":"error","code":153}')).toEqual({
      type: 'error',
      code: 153,
    });
    expect(parseYouTubeBridgeMessage('not-json')).toBeNull();
  });
});

describe('feedBlender small-catalog fallback', () => {
  it('prioritizes unseen videos first and never returns empty when all videos are seen', () => {
    const videos = [makeVideo('a'), makeVideo('b'), makeVideo('c')];
    const seen = new Set(['a', 'b', 'c']);
    const allSeenResult = blendFeed(videos, [], [], seen, 5, undefined, 'cold');
    expect(allSeenResult.map((v) => v.id)).toEqual(['a', 'b', 'c']);

    const partialSeen = new Set(['a']);
    const mixedResult = blendFeed(videos, [], [], partialSeen, 5, undefined, 'cold');
    expect(mixedResult[mixedResult.length - 1].id).toBe('a');
    expect(mixedResult.map((v) => v.id).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('YouTubeFeedPlayer', () => {
  it('mounts zero WebViews when shouldMount is false and mounts with fresh autoplay/mute on activation', () => {
    const { queryByTestId, getByTestId, rerender } = render(
      <YouTubeFeedPlayer
        videoId="XJwn-VYxWek"
        shouldMount={false}
        autoplay={false}
        isMuted={true}
      />,
    );
    expect(queryByTestId('mock-webview')).toBeNull();

    rerender(
      <YouTubeFeedPlayer
        videoId="XJwn-VYxWek"
        shouldMount={true}
        autoplay={true}
        isMuted={false}
      />,
    );
    const webView = getByTestId('mock-webview');
    expect(webView.props.source.html).toContain('autoplay: 1');
    expect(webView.props.source.html).toContain('mute: 0');
  });
});

describe('VerticalVideoFeed & VideoGridFeed channel hardening', () => {
  beforeEach(() => {
    useVideoFeedStore.getState().reset();
  });

  it('resets active video on feedKey channel switch', () => {
    const firstFeed = [makeVideo('fy-1'), makeVideo('fy-2')];
    const secondFeed = [makeVideo('tr-1'), makeVideo('tr-2')];

    const { rerender } = renderWithTheme(
      <VerticalVideoFeed videos={firstFeed} feedKey="for-you" />,
    );
    expect(useVideoFeedStore.getState().activeVideo.videoId).toBe('fy-1');

    rerender(
      <VerticalVideoFeed videos={secondFeed} feedKey="trending" />,
    );
    expect(useVideoFeedStore.getState().activeVideo.videoId).toBe('tr-1');
  });

  it('renders error state with Retry button when feed query fails with no items', () => {
    const onRetry = jest.fn();
    const { getByText, getByRole } = renderWithTheme(
      <VerticalVideoFeed
        videos={[]}
        isError
        errorMessage="Network offline"
        onRetry={onRetry}
      />,
    );
    expect(getByText('Unable to load videos')).toBeTruthy();
    expect(getByText('Network offline')).toBeTruthy();
    fireEvent.press(getByRole('button', { name: 'Retry loading videos' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders grid cards with compact counts, handles selection, and shows error retry in VideoGridFeed', () => {
    const onSelect = jest.fn();
    const onRetry = jest.fn();
    const video = makeVideo('g-1', {
      title: 'Delta Stops Aggressor',
      videoUrl: 'https://www.youtube.com/shorts/v0eVk90kwWg',
      views: 1420,
      likes: 118,
    });

    const grid = renderWithTheme(
      <VideoGridFeed videos={[video]} onSelectVideo={onSelect} />,
    );
    expect(grid.getByText('Delta Stops Aggressor')).toBeTruthy();
    expect(grid.getByText('YT')).toBeTruthy();
    expect(grid.getByText('1.4K')).toBeTruthy();
    expect(grid.getByText('118')).toBeTruthy();
    expect(grid.queryByText('118 views')).toBeNull();
    expect(
      grid.getByRole('button', { name: 'Delta Stops Aggressor. 1.4K views.' }),
    ).toBeTruthy();
    fireEvent.press(grid.getByText('Delta Stops Aggressor'));
    expect(onSelect).toHaveBeenCalledWith(video);

    const errGrid = renderWithTheme(
      <VideoGridFeed
        videos={[]}
        isError
        errorMessage="Server unavailable"
        onRetry={onRetry}
        onSelectVideo={onSelect}
      />,
    );
    expect(errGrid.getByText('Server unavailable')).toBeTruthy();
    fireEvent.press(errGrid.getByRole('button', { name: 'Retry loading videos' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('Video overlay clearance invariants', () => {
  it('clears the 56dp progress bar+duration row and keeps FAB below Share', () => {
    expect(BOTTOM_INFO_CLEARANCE).toBeGreaterThan(56);
    const tallLayout = computeSideActionsLayout(740, 68, true);
    const shareOffsetAboveTabBar = tallLayout.bottom - 68;
    const fabTopAboveTabBar = 16 + 56;
    expect(shareOffsetAboveTabBar - fabTopAboveTabBar).toBeGreaterThanOrEqual(16);
  });
});
