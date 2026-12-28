import React from 'react';
import { act, fireEvent } from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils';
import { VideoPlayer } from '@/components/video/VideoPlayer';

const mockHandle = {
  play: jest.fn(),
  pause: jest.fn(),
  seekTo: jest.fn(),
  setMuted: jest.fn(),
  setVolume: jest.fn(),
  setPlaybackRate: jest.fn(),
  reload: jest.fn(),
};
const callOrder: string[] = [];
let latestYouTubeProps: {
  onReady?: (duration: number) => void;
  onError?: (code: number) => void;
} | null = null;

jest.mock('@/components/video/YouTubeFeedPlayer', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    YouTubeFeedPlayer: ReactActual.forwardRef((props: { onReady?: (d: number) => void; onError?: (c: number) => void }, ref: React.ForwardedRef<unknown>) => {
      latestYouTubeProps = props;
      ReactActual.useImperativeHandle(ref, () => mockHandle);
      return ReactActual.createElement(View, { testID: 'stub-youtube-player' });
    }),
  };
});

jest.mock('expo-video', () => ({
  useVideoPlayer: () => ({
    loop: false,
    muted: false,
    volume: 1,
    duration: 0,
    currentTime: 0,
    playbackRate: 1,
    play: jest.fn(),
    pause: jest.fn(),
    replaceAsync: jest.fn(async () => undefined),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  }),
  VideoView: 'VideoView',
}));

jest.mock('expo-screen-orientation', () => ({
  lockAsync: jest.fn(async () => undefined),
  unlockAsync: jest.fn(async () => undefined),
  OrientationLock: { LANDSCAPE: 1, PORTRAIT_UP: 2 },
}));

describe('VideoPlayer YouTube Retry volume restoration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    callOrder.length = 0;
    latestYouTubeProps = null;
    mockHandle.setVolume.mockImplementation(() => callOrder.push('setVolume'));
    mockHandle.setMuted.mockImplementation(() => callOrder.push('setMuted'));
    mockHandle.setPlaybackRate.mockImplementation(() => callOrder.push('setPlaybackRate'));
  });

  it('calls setVolume before setMuted in onReady after Retry reloads the YouTube player', () => {
    const { getByText } = renderWithProviders(
      <VideoPlayer
        videoSource="https://www.youtube.com/watch?v=XJwn-VYxWek"
        videoDetails={null}
        onClose={jest.fn()}
        autoPlay={false}
      />,
    );

    act(() => {
      latestYouTubeProps?.onError?.(-3);
    });
    fireEvent.press(getByText('Retry'));
    expect(mockHandle.reload).toHaveBeenCalledTimes(1);

    callOrder.length = 0;
    act(() => {
      latestYouTubeProps?.onReady?.(42);
    });

    expect(mockHandle.setVolume).toHaveBeenCalledWith(1);
    expect(mockHandle.setMuted).toHaveBeenCalledWith(false);
    expect(callOrder.slice(0, 2)).toEqual(['setVolume', 'setMuted']);
  });
});
