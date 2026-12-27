import React from 'react';
import { AccessibilityInfo, Alert, Platform, Text } from 'react-native';
import { renderWithProviders, screen, fireEvent } from '@/test-utils';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { EditProfileModal } from '@/components/profile/EditProfileModal';
import VideoAdComponent from '@/components/ads/VideoAdComponent';
import ApiTestScreen from '@/app/api-test';
import appConfig from '@/app.json';
import type { Ad } from '@/types';
import {
  LEGAL_URLS,
  generateVideoShareUrl,
  generateSurveyShareUrl,
  generateReferralShareUrl,
} from '@/utils/share';

jest.mock('expo-router', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const { Text: RNText } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    Redirect: ({ href }: { href: string }) => ReactActual.createElement(RNText, { testID: 'redirect' }, href),
    router: { back: jest.fn(), push: jest.fn(), replace: jest.fn() },
  };
});

jest.mock('expo-video', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    VideoView: (props: { children?: React.ReactNode }) =>
      ReactActual.createElement('VideoView', props, props.children),
    useVideoPlayer: () => ({
      play: jest.fn(),
      pause: jest.fn(),
      replace: jest.fn(),
      release: jest.fn(),
      addListener: jest.fn(() => ({ remove: jest.fn() })),
      loop: false,
      muted: true,
      currentTime: 0,
      duration: 30,
    }),
  };
});

jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted' })),
  requestCameraPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted' })),
  launchImageLibraryAsync: jest.fn(() => Promise.resolve({ canceled: true })),
  launchCameraAsync: jest.fn(() => Promise.resolve({ canceled: true })),
  MediaTypeOptions: { Images: 'Images' },
}));

jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: jest.fn(),
  SaveFormat: { JPEG: 'jpeg' },
}));

describe('utils/share canonical URLs', () => {
  it('generates encoded share URLs under the canonical domain', () => {
    expect(generateVideoShareUrl('vid 1/2')).toBe(
      'https://delipucash-latest.vercel.app/video/vid%201%2F2?utm_source=app&utm_medium=share&utm_campaign=video',
    );
    expect(generateSurveyShareUrl('survey id?')).toBe(
      'https://delipucash-latest.vercel.app/survey/survey%20id%3F',
    );
    expect(generateReferralShareUrl('REF 2026+')).toBe(
      'https://delipucash-latest.vercel.app/invite/REF%202026%2B',
    );
    expect(LEGAL_URLS.privacy).toBe('https://mpairwe7.github.io/delipucash_latest/privacy.html');
    expect(LEGAL_URLS.terms).toBe('https://mpairwe7.github.io/delipucash_latest/terms.html');
  });
});

describe('components/ErrorBoundary', () => {
  it('avoids duplicate AccessibilityInfo announcement on Android default fallback and recovers on retry', () => {
    const previousOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });

    let shouldThrow = true;
    const Boom = () => {
      if (shouldThrow) throw new Error('Simulated crash');
      return <Text>Recovered screen</Text>;
    };
    const onError = jest.fn();
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});

    try {
      renderWithProviders(
        <ErrorBoundary screenName="TestScreen" onError={onError}>
          <Boom />
        </ErrorBoundary>,
      );

      expect(screen.getByRole('alert')).toBeTruthy();
      expect(screen.getByText('Something went wrong')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(announceSpy).not.toHaveBeenCalled();

      shouldThrow = false;
      fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
      expect(screen.getByText('Recovered screen')).toBeTruthy();
    } finally {
      Object.defineProperty(Platform, 'OS', { value: previousOS, configurable: true });
      announceSpy.mockRestore();
      consoleSpy.mockRestore();
    }
  });

  it('announces once via AccessibilityInfo on iOS default fallback', () => {
    const previousOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });

    const Boom = () => {
      throw new Error('iOS crash');
    };
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});

    try {
      renderWithProviders(
        <ErrorBoundary screenName="IOSScreen">
          <Boom />
        </ErrorBoundary>,
      );

      expect(screen.getByRole('alert')).toBeTruthy();
      expect(announceSpy).toHaveBeenCalledTimes(1);
      expect(announceSpy).toHaveBeenCalledWith(
        'An error occurred in IOSScreen. Please try again.',
      );
    } finally {
      Object.defineProperty(Platform, 'OS', { value: previousOS, configurable: true });
      announceSpy.mockRestore();
      consoleSpy.mockRestore();
    }
  });

  it('announces once via AccessibilityInfo when rendering a custom fallback', () => {
    const previousOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });

    const Boom = () => {
      throw new Error('Custom fallback crash');
    };
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});

    try {
      renderWithProviders(
        <ErrorBoundary screenName="CustomScreen" fallback={<Text>Custom fallback</Text>}>
          <Boom />
        </ErrorBoundary>,
      );

      expect(screen.getByText('Custom fallback')).toBeTruthy();
      expect(announceSpy).toHaveBeenCalledTimes(1);
      expect(announceSpy).toHaveBeenCalledWith(
        'An error occurred in CustomScreen. Please try again.',
      );
    } finally {
      Object.defineProperty(Platform, 'OS', { value: previousOS, configurable: true });
      announceSpy.mockRestore();
      consoleSpy.mockRestore();
    }
  });
});

describe('app/api-test production guard', () => {
  it('redirects away when __DEV__ is false', () => {
    const globalWithDev = globalThis as unknown as { __DEV__: boolean };
    const previousDev = globalWithDev.__DEV__;
    globalWithDev.__DEV__ = false;

    try {
      renderWithProviders(<ApiTestScreen />);
      expect(screen.getByTestId('redirect').props.children).toBe('/(tabs)/home-redesigned');
    } finally {
      globalWithDev.__DEV__ = previousDev;
    }
  });

  it('renders the dev test UI without redirecting when __DEV__ is true', () => {
    const globalWithDev = globalThis as unknown as { __DEV__: boolean };
    const previousDev = globalWithDev.__DEV__;
    globalWithDev.__DEV__ = true;

    try {
      renderWithProviders(<ApiTestScreen />);
      expect(screen.queryByTestId('redirect')).toBeNull();
      expect(screen.getByText('Setup Instructions')).toBeTruthy();
    } finally {
      globalWithDev.__DEV__ = previousDev;
    }
  });
});

describe('app.json Android deep links', () => {
  it('includes /survey pathPrefix under the canonical domain', () => {
    const data = appConfig.expo.android.intentFilters.flatMap((f) => f.data);
    expect(data).toContainEqual({
      scheme: 'https',
      host: 'delipucash-latest.vercel.app',
      pathPrefix: '/survey',
    });
  });
});

describe('components/ads/VideoAdComponent fullscreen control', () => {
  const sampleAd: Ad = {
    id: 'ad-1',
    title: 'Sample Video Ad',
    headline: 'Try it',
    description: 'Ad description',
    imageUrl: null,
    videoUrl: 'https://example.com/ad.mp4',
    thumbnailUrl: 'https://example.com/thumb.jpg',
    type: 'video',
    placement: 'video',
    sponsored: true,
    views: 0,
    clicks: 0,
    impressions: 0,
    conversions: 0,
    isActive: true,
    startDate: null,
    endDate: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    userId: 'user-1',
    priority: 1,
    frequency: null,
    lastShown: null,
    targetUrl: 'https://example.com',
    callToAction: 'learn_more',
    pricingModel: 'cpm',
    totalBudget: 100,
    bidAmount: 1,
    dailyBudgetLimit: null,
    amountSpent: 0,
    targetAgeRanges: null,
    targetGender: 'all',
    targetLocations: null,
    targetInterests: null,
    enableRetargeting: false,
    status: 'approved',
    rejectionReason: null,
    approvedAt: null,
    approvedBy: null,
  };

  it('omits the fullscreen button when onFullscreen is not provided', () => {
    renderWithProviders(<VideoAdComponent ad={sampleAd} showThumbnail={false} showControls />);
    expect(screen.queryByRole('button', { name: 'Fullscreen' })).toBeNull();
  });

  it('renders the fullscreen button and calls onFullscreen(ad) when provided', () => {
    const onFullscreen = jest.fn();
    renderWithProviders(
      <VideoAdComponent
        ad={sampleAd}
        showThumbnail={false}
        showControls
        onFullscreen={onFullscreen}
      />,
    );
    fireEvent.press(screen.getByRole('button', { name: 'Fullscreen' }));
    expect(onFullscreen).toHaveBeenCalledTimes(1);
    expect(onFullscreen).toHaveBeenCalledWith(sampleAd);
  });
});

describe('components/profile/EditProfileModal whitespace handling', () => {
  it('does not prompt unsaved changes when closing stored values with trailing whitespace', () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const onClose = jest.fn();
    const onSave = jest.fn(() => Promise.resolve());

    try {
      renderWithProviders(
        <EditProfileModal
          visible
          user={{
            firstName: ' Alice ',
            lastName: ' Doe  ',
            email: 'alice@example.com',
            telephone: ' +256700000001 ',
          }}
          onSave={onSave}
          onClose={onClose}
        />,
      );

      const firstNameInput = screen.getByLabelText('First name');
      fireEvent.changeText(firstNameInput, 'Alicia');
      fireEvent.changeText(firstNameInput, 'Alice');

      fireEvent.press(screen.getByRole('button', { name: /close/i }));
      expect(alertSpy).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      alertSpy.mockRestore();
    }
  });
});
