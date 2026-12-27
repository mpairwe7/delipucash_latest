import React from 'react';
import { AccessibilityInfo, Alert, Modal, Platform, Text } from 'react-native';
import { renderWithProviders, screen, fireEvent, waitFor, act } from '@/test-utils';
import { router } from 'expo-router';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { EditProfileModal } from '@/components/profile/EditProfileModal';
import { BottomControls } from '@/components/livestream/BottomControls';
import { RedemptionModal } from '@/components/quiz/RedemptionModal';
import { SupportSubmissionModal } from '@/components/support/SupportSubmissionModal';
import { ContactCard } from '@/components/support/ContactCard';
import VideoAdComponent from '@/components/ads/VideoAdComponent';
import ApiTestScreen from '@/app/api-test';
import appConfig from '@/app.json';
import easConfig from '@/eas.json';
import pkg from '@/package.json';
import * as configHooks from '@/services/configHooks';
import * as tawkConfig from '@/utils/tawkConfig';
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
  const withPlatformOS = (os: 'ios' | 'android', fn: () => void) => {
    const descriptor = Object.getOwnPropertyDescriptor(Platform, 'OS');
    Object.defineProperty(Platform, 'OS', {
      value: os,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    try {
      fn();
    } finally {
      if (descriptor) Object.defineProperty(Platform, 'OS', descriptor);
    }
  };

  it('avoids duplicate AccessibilityInfo announcement on Android default fallback and recovers on retry', () => {
    let shouldThrow = true;
    const Boom = () => {
      if (shouldThrow) throw new Error('Simulated crash');
      return <Text>Recovered screen</Text>;
    };
    const onError = jest.fn();
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});

    try {
      withPlatformOS('android', () => {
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
      });
    } finally {
      announceSpy.mockRestore();
      consoleSpy.mockRestore();
    }
  });

  it('announces once via AccessibilityInfo on iOS default fallback', () => {
    const Boom = () => {
      throw new Error('iOS crash');
    };
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});

    try {
      withPlatformOS('ios', () => {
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
      });
    } finally {
      announceSpy.mockRestore();
      consoleSpy.mockRestore();
    }
  });

  it('announces once via AccessibilityInfo when rendering a custom fallback', () => {
    const Boom = () => {
      throw new Error('Custom fallback crash');
    };
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});

    try {
      withPlatformOS('android', () => {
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
      });
    } finally {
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

describe('components/livestream/BottomControls optional handlers', () => {
  it('omits Music, Effects, Gallery, and Filters buttons when handlers are not provided', () => {
    renderWithProviders(
      <BottomControls isRecording={false} isUploading={false} onRecordPress={jest.fn()} />,
    );
    expect(screen.queryByText('Music')).toBeNull();
    expect(screen.queryByText('Effects')).toBeNull();
    expect(screen.queryByText('Gallery')).toBeNull();
    expect(screen.queryByText('Filters')).toBeNull();
  });

  it('renders optional control buttons when handlers are provided', () => {
    renderWithProviders(
      <BottomControls
        isRecording={false}
        isUploading={false}
        onRecordPress={jest.fn()}
        onMusicPress={jest.fn()}
        onEffectsPress={jest.fn()}
        onGalleryPress={jest.fn()}
        onFiltersPress={jest.fn()}
      />,
    );
    expect(screen.getByText('Music')).toBeTruthy();
    expect(screen.getByText('Effects')).toBeTruthy();
    expect(screen.getByText('Gallery')).toBeTruthy();
    expect(screen.getByText('Filters')).toBeTruthy();
  });
});

describe('components/quiz/RedemptionModal deterministic dismiss navigation', () => {
  const mockConfig: configHooks.RewardConfig = {
    surveyCompletionPoints: 10,
    pointsToCashNumerator: 10,
    pointsToCashDenominator: 1,
    minWithdrawalPoints: 100,
    defaultRegularRewardAmount: 500,
    defaultInstantRewardAmount: 500,
    referralBonusPoints: 50,
  };

  async function driveToSuccess(onClose: jest.Mock) {
    const onRedeem = jest.fn().mockResolvedValue({ success: true, transactionRef: 'tx-123' });
    const rendered = renderWithProviders(
      <RedemptionModal
        visible
        availableAmount={500}
        onClose={onClose}
        onRedeem={onRedeem}
        initialType="CASH"
        initialProvider="MTN"
        initialPhone="0771234567"
      />,
    );

    fireEvent.press(screen.getByLabelText(/100 points/));
    fireEvent.press(screen.getByText('Review & Confirm'));
    await waitFor(() => expect(screen.getByText('Confirm & Redeem')).toBeTruthy());
    fireEvent.press(screen.getByText('Confirm & Redeem'));
    await waitFor(() => expect(screen.getByText('View Transactions')).toBeTruthy());
    return rendered;
  }

  afterEach(() => {
    jest.restoreAllMocks();
    (router.push as jest.Mock).mockClear();
  });

  it('pushes transactions route via Modal onDismiss on iOS without setTimeout', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(Platform, 'OS');
    Object.defineProperty(Platform, 'OS', {
      value: 'ios',
      writable: true,
      enumerable: true,
      configurable: true,
    });
    jest.spyOn(configHooks, 'useRewardConfig').mockReturnValue({
      data: mockConfig,
    } as ReturnType<typeof configHooks.useRewardConfig>);
    const onClose = jest.fn();

    try {
      const rendered = await driveToSuccess(onClose);
      fireEvent.press(screen.getByText('View Transactions'));

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(router.push).not.toHaveBeenCalled();

      const modal = rendered.UNSAFE_getByType(Modal);
      act(() => {
        modal.props.onDismiss?.();
      });
      expect(router.push).toHaveBeenCalledTimes(1);
      expect(router.push).toHaveBeenCalledWith('/(tabs)/transactions');
    } finally {
      if (descriptor) Object.defineProperty(Platform, 'OS', descriptor);
    }
  });

  it('pushes transactions route via requestAnimationFrame on Android', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(Platform, 'OS');
    Object.defineProperty(Platform, 'OS', {
      value: 'android',
      writable: true,
      enumerable: true,
      configurable: true,
    });
    jest.spyOn(configHooks, 'useRewardConfig').mockReturnValue({
      data: mockConfig,
    } as ReturnType<typeof configHooks.useRewardConfig>);
    const rafCallbacks: FrameRequestCallback[] = [];
    jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const onClose = jest.fn();

    try {
      await driveToSuccess(onClose);
      fireEvent.press(screen.getByText('View Transactions'));

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(router.push).not.toHaveBeenCalled();

      act(() => {
        rafCallbacks.forEach((cb) => cb(0));
      });
      expect(router.push).toHaveBeenCalledTimes(1);
      expect(router.push).toHaveBeenCalledWith('/(tabs)/transactions');
    } finally {
      if (descriptor) Object.defineProperty(Platform, 'OS', descriptor);
    }
  });
});

describe('components/support/SupportSubmissionModal backdrop dismiss', () => {
  it('calls onClose when tapping the backdrop while idle', () => {
    const onClose = jest.fn();
    renderWithProviders(
      <SupportSubmissionModal visible mode="feedback" onClose={onClose} />,
    );
    fireEvent.press(screen.getByTestId('support-modal-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('components/support/ContactCard live chat availability guard', () => {
  it('does not navigate to /live-chat when contact.available is false even if Tawk is configured', () => {
    const tawkSpy = jest.spyOn(tawkConfig, 'isTawkConfigured').mockReturnValue(true);
    (router.push as jest.Mock).mockClear();

    try {
      renderWithProviders(
        <ContactCard
          contact={{
            id: 'contact_4',
            type: 'chat',
            label: 'Live Chat',
            value: 'in-app',
            available: false,
            workingHours: '24/7 maintenance',
          }}
        />,
      );
      const card = screen.getByRole('button', { name: /Live Chat/ });
      expect(card.props.accessibilityHint).toBe('Live chat is currently unavailable');
      fireEvent.press(card);
      expect(router.push).not.toHaveBeenCalled();
    } finally {
      tawkSpy.mockRestore();
    }
  });
});

describe('package.json CI lint gate', () => {
  it('runs eslint across the full repo with zero warnings', () => {
    expect(pkg.scripts.lint).toBe('eslint . --max-warnings=0');
  });
});

describe('eas.json API URL configuration', () => {
  it('sets canonical EXPO_PUBLIC_API_URL for preview and production builds', () => {
    expect(easConfig.build.preview.env.EXPO_PUBLIC_API_URL).toBe(
      'https://delipucash-latest.vercel.app',
    );
    expect(easConfig.build.production.env.EXPO_PUBLIC_API_URL).toBe(
      'https://delipucash-latest.vercel.app',
    );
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
