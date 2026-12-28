import React from 'react';
import { renderHook, waitFor, fireEvent, act } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import {
  renderWithProviders,
  screen,
  createProvidersWrapper,
  createTestQueryClient,
} from '@/test-utils';
import { SPACING } from '@/utils/theme';
import apis from '@/services/api';
import {
  queryKeys,
  useSurvey,
  useRunningSurveys,
  useUpcomingSurveys,
  useCompletedSurveys,
} from '@/services/hooks';
import {
  findCachedQuestion,
  questionQueryKeys,
  useInfiniteQuestionsFeed,
} from '@/services/questionHooks';
import { useScreenAds } from '@/services/adHooksRefactored';
import { useSurveyAttemptStore } from '@/store/SurveyAttemptStore';
import { useSurveyUIStore } from '@/store/SurveyUIStore';
import { useQuestionUIStore } from '@/store';
import { SurveyCard } from '@/components/cards/SurveyCard';
import { QuestionFeedItem } from '@/components/feed/QuestionFeedItem';
import SurveysScreen from '@/app/(tabs)/surveys-new';
import QuestionsScreen from '@/app/(tabs)/questions-new';
import {
  makeSurvey,
  makeSurveyWithQuestions,
  makeSurveyQuery,
} from '@/__tests__/fixtures/survey.factory';
import {
  makeFeedPage,
  makeFeedQuestion,
  makeInfiniteFeedResult,
} from '@/__tests__/fixtures/question.factory';

let mockSearchQuery = '';
let mockIsTablet = false;
let mockBottomInset = 0;
const mockSetSearchQuery = jest.fn((next: string) => {
  mockSearchQuery = next;
});
let lastSearchOverlayProps: {
  suggestions?: string[];
  resultsCount?: number | null;
  visible?: boolean;
} | null = null;
let lastCreateWizardProps: {
  visible?: boolean;
  onClose?: () => void;
} | null = null;
let lastSurveyFabProps: { bottomOffset?: number } | null = null;

jest.mock('react-native-safe-area-context', () => {
  const actual = jest.requireActual('react-native-safe-area-context');
  return {
    __esModule: true,
    ...actual,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: mockBottomInset, left: 0 }),
  };
});

jest.mock('@/hooks/useResponsiveLayout', () => {
  const actual = jest.requireActual('@/hooks/useResponsiveLayout');
  return {
    __esModule: true,
    ...actual,
    useResponsiveLayout: () => ({
      ...actual.useResponsiveLayout(),
      isTablet: mockIsTablet,
    }),
  };
});

jest.mock('expo-router', () => ({
  __esModule: true,
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({}),
}));

jest.mock('@/services/api', () => {
  const actual = jest.requireActual('@/services/api');
  return {
    __esModule: true,
    ...actual,
    default: {
      ...actual.default,
      surveys: {
        ...actual.default.surveys,
        getById: jest.fn(),
      },
    },
  };
});

jest.mock('@/services/hooks', () => ({
  ...jest.requireActual('@/services/hooks'),
  useRunningSurveys: jest.fn(),
  useUpcomingSurveys: jest.fn(),
  useCompletedSurveys: jest.fn(),
}));

jest.mock('@/services/questionHooks', () => ({
  ...jest.requireActual('@/services/questionHooks'),
  useInfiniteQuestionsFeed: jest.fn(),
  useUserQuestionsStats: jest.fn(() => ({ data: undefined, isLoading: false, refetch: jest.fn() })),
  useQuestionsLeaderboard: jest.fn(() => ({ data: undefined })),
  usePrefetchQuestions: jest.fn(() => jest.fn()),
  useVoteQuestion: jest.fn(() => ({ mutate: jest.fn() })),
  useCreateQuestion: jest.fn(() => ({ mutateAsync: jest.fn(), isPending: false })),
}));

jest.mock('@/services/notificationHooks', () => ({
  __esModule: true,
  useUnreadNotificationCount: () => ({ data: 0 }),
}));

jest.mock('@/services/purchasesHooks', () => ({
  __esModule: true,
  useSurveyCreatorAccess: () => ({
    canCreateSurvey: true,
    isLoading: false,
    subscription: null,
    refetch: jest.fn(),
  }),
}));

jest.mock('@/services/useShouldShowAds', () => ({
  __esModule: true,
  useShouldShowAds: () => ({ shouldShowAds: false }),
}));

jest.mock('@/services/adHooksRefactored', () => ({
  __esModule: true,
  useScreenAds: jest.fn(() => ({ data: undefined, refetch: jest.fn() })),
  useRecordAdClick: () => ({ mutate: jest.fn() }),
  useRecordAdImpression: () => ({ mutate: jest.fn() }),
}));

jest.mock('@/services/configHooks', () => ({
  ...jest.requireActual('@/services/configHooks'),
  useRewardConfig: () => ({
    data: {
      surveyCompletionPoints: 10,
      pointsToCashNumerator: 2000,
      pointsToCashDenominator: 50,
      minWithdrawalPoints: 50,
      defaultRegularRewardAmount: 200,
      defaultInstantRewardAmount: 500,
      referralBonusPoints: 60,
    },
  }),
}));

jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  formatCurrency: (n: number) => `UGX ${n}`,
}));

jest.mock('@/hooks/useSearch', () => ({
  __esModule: true,
  useSearch: () => ({
    query: mockSearchQuery,
    setQuery: mockSetSearchQuery,
    filteredResults: [],
    isSearching: mockSearchQuery.trim().length > 0,
    recentSearches: ['recent one'],
    removeFromHistory: jest.fn(),
    clearHistory: jest.fn(),
    submitSearch: jest.fn(),
    clearSearch: jest.fn(),
    hasNoResults: false,
  }),
}));

jest.mock('@/utils/useUser', () => ({
  __esModule: true,
  default: () => ({ data: { id: 'u-1', firstName: 'Test' }, loading: false }),
}));

jest.mock('@/utils/auth', () => ({
  ...jest.requireActual('@/utils/auth'),
  useAuth: () => ({ isAuthenticated: true, isReady: true, auth: { user: { id: 'u-1', role: 'USER' } } }),
  useAuthModal: (selector: (s: { open: () => void; close: () => void }) => unknown) =>
    typeof selector === 'function' ? selector({ open: jest.fn(), close: jest.fn() }) : jest.fn(),
}));

jest.mock('@/utils/auth/useAuth', () => ({
  __esModule: true,
  useAuth: () => ({ isReady: true, isAuthenticated: true }),
}));

jest.mock('@/components', () => {
  const actual = jest.requireActual('@/components');
  return {
    __esModule: true,
    ...actual,
    SearchOverlay: (props: {
      suggestions?: string[];
      resultsCount?: number | null;
      visible?: boolean;
    }) => {
      lastSearchOverlayProps = props;
      return null;
    },
  };
});

jest.mock('@/components/payment', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const InlinePremiumSection = ReactActual.forwardRef(() => null);
  InlinePremiumSection.displayName = 'InlinePremiumSection';
  return { __esModule: true, InlinePremiumSection };
});

jest.mock('@/components/ads', () => ({
  __esModule: true,
  AdPlacementWrapper: ({ children }: { children?: React.ReactNode }) => children ?? null,
  BetweenContentAd: () => null,
  InFeedAd: () => null,
}));

jest.mock('@/components/survey', () => ({
  ...jest.requireActual('@/components/survey'),
  SurveyTemplatesGallery: () => null,
  ImportWizard: () => null,
  SurveyCreationFAB: (props: { bottomOffset?: number }) => {
    lastSurveyFabProps = props;
    return null;
  },
}));

jest.mock('@/components/feed', () => ({
  ...jest.requireActual('@/components/feed'),
  DailyProgress: () => null,
  LeaderboardSnippet: () => null,
  RewardProgress: () => null,
  AnswerEarnCTA: () => null,
  InstantRewardCTA: () => null,
  AskCommunityCTA: () => null,
  CreateQuestionWizard: (props: { visible?: boolean; onClose?: () => void }) => {
    lastCreateWizardProps = props;
    return null;
  },
}));

const mockGetSurveyById = apis.surveys.getById as jest.Mock;
const mockRunning = useRunningSurveys as jest.Mock;
const mockUpcoming = useUpcomingSurveys as jest.Mock;
const mockCompleted = useCompletedSurveys as jest.Mock;
const mockFeed = useInfiniteQuestionsFeed as jest.Mock;
const mockUseScreenAds = useScreenAds as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockSearchQuery = '';
  mockIsTablet = false;
  mockBottomInset = 0;
  lastSearchOverlayProps = null;
  lastCreateWizardProps = null;
  lastSurveyFabProps = null;
  mockRunning.mockReturnValue(makeSurveyQuery([]));
  mockUpcoming.mockReturnValue(makeSurveyQuery([]));
  mockCompleted.mockReturnValue(makeSurveyQuery([]));
  mockFeed.mockReturnValue(makeInfiniteFeedResult());
  useSurveyUIStore.setState({ activeTab: 'running' });
  useQuestionUIStore.setState({ selectedTab: 'for-you' });
  useSurveyAttemptStore.setState({
    activeSurveyId: null,
    answers: {},
    currentQuestionIndex: 0,
    totalQuestions: 0,
    startedAt: null,
    lastSavedAt: null,
    submissionStatus: 'idle',
    submissionError: null,
    submittedReward: null,
    drafts: {},
  });
});

describe('SurveyAttemptStore.startAttempt draft recovery', () => {
  it('resumes a valid draft (<30d), syncs totalQuestions, and clamps out-of-bounds index', () => {
    const startedAt = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    useSurveyAttemptStore.setState({
      drafts: {
        's-1': {
          surveyId: 's-1',
          answers: { 'q-1': 'Saved answer' },
          currentIndex: 9,
          startedAt,
          lastSavedAt: startedAt,
          totalQuestions: 10,
        },
      },
    });

    useSurveyAttemptStore.getState().startAttempt('s-1', 3);
    const state = useSurveyAttemptStore.getState();

    expect(state.answers).toEqual({ 'q-1': 'Saved answer' });
    expect(state.totalQuestions).toBe(3);
    expect(state.currentQuestionIndex).toBe(2);
  });

  it('clears drafts older than 30 days and starts fresh', () => {
    const expiredStartedAt = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();
    useSurveyAttemptStore.setState({
      drafts: {
        's-expired': {
          surveyId: 's-expired',
          answers: { 'q-1': 'Stale answer' },
          currentIndex: 2,
          startedAt: expiredStartedAt,
          lastSavedAt: expiredStartedAt,
          totalQuestions: 5,
        },
      },
    });

    useSurveyAttemptStore.getState().startAttempt('s-expired', 5);
    const state = useSurveyAttemptStore.getState();

    expect(state.answers).toEqual({});
    expect(state.currentQuestionIndex).toBe(0);
    expect(state.drafts['s-expired']).toBeUndefined();
  });

  it('clears an expired draft in a single store notification and expires corrupt startedAt', () => {
    const expiredStartedAt = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();
    useSurveyAttemptStore.setState({
      drafts: {
        's-atomic': {
          surveyId: 's-atomic',
          answers: { 'q-1': 'Old' },
          currentIndex: 1,
          startedAt: expiredStartedAt,
          lastSavedAt: expiredStartedAt,
          totalQuestions: 3,
        },
        's-corrupt': {
          surveyId: 's-corrupt',
          answers: { 'q-1': 'Bad date' },
          currentIndex: 0,
          startedAt: 'not-a-date',
          lastSavedAt: expiredStartedAt,
          totalQuestions: 2,
        },
      },
    });

    const listener = jest.fn();
    const unsub = useSurveyAttemptStore.subscribe(listener);
    useSurveyAttemptStore.getState().startAttempt('s-atomic', 3);
    unsub();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(useSurveyAttemptStore.getState().drafts['s-atomic']).toBeUndefined();

    expect(useSurveyAttemptStore.getState().resumeAttempt('s-corrupt')).toBe(false);
    expect(useSurveyAttemptStore.getState().drafts['s-corrupt']).toBeUndefined();
  });

  it('clamps negative currentIndex to 0 in both startAttempt and resumeAttempt', () => {
    const freshStartedAt = new Date().toISOString();
    useSurveyAttemptStore.setState({
      drafts: {
        's-neg': {
          surveyId: 's-neg',
          answers: { 'q-1': 'Saved' },
          currentIndex: -4,
          startedAt: freshStartedAt,
          lastSavedAt: freshStartedAt,
          totalQuestions: 3,
        },
      },
    });

    useSurveyAttemptStore.getState().startAttempt('s-neg', 3);
    expect(useSurveyAttemptStore.getState().currentQuestionIndex).toBe(0);

    expect(useSurveyAttemptStore.getState().resumeAttempt('s-neg')).toBe(true);
    expect(useSurveyAttemptStore.getState().currentQuestionIndex).toBe(0);
  });
});

describe('findCachedQuestion', () => {
  it('finds a question across multi-page infinite feed cache and returns undefined on miss', () => {
    const queryClient = createTestQueryClient();
    const target = makeFeedQuestion({ id: 'q-page-2', text: 'Page 2 question' });
    queryClient.setQueryData(questionQueryKeys.feed('latest', 20, ''), {
      pages: [
        makeFeedPage(1, { questions: [makeFeedQuestion({ id: 'q-page-1' })] }),
        makeFeedPage(1, { questions: [target] }),
      ],
      pageParams: [1, 2],
    });

    expect(findCachedQuestion(queryClient, 'q-page-2')).toEqual({
      ...target,
      responses: [],
    });
    expect(findCachedQuestion(queryClient, 'q-missing')).toBeUndefined();
  });
});

describe('useSurvey reliability & placeholderData', () => {
  it('throws when response.success is false', async () => {
    const queryClient = createTestQueryClient();
    mockGetSurveyById.mockResolvedValue({ success: false, data: null, error: 'Server exploded' });

    const { result } = renderHook(() => useSurvey('s-err'), {
      wrapper: createProvidersWrapper(queryClient),
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe('Server exploded');
  });

  it('seeds placeholderData only when cached running survey has non-empty uploads', async () => {
    const fullSurvey = makeSurveyWithQuestions(undefined, { id: 's-full', title: 'Full Survey' });
    const partialSurvey = makeSurvey({ id: 's-partial', uploads: [] });
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.runningSurveys, [fullSurvey, partialSurvey]);

    let resolveFull!: (val: unknown) => void;
    mockGetSurveyById.mockImplementation(
      () => new Promise((resolve) => { resolveFull = resolve; })
    );

    const fullHook = renderHook(() => useSurvey('s-full'), {
      wrapper: createProvidersWrapper(queryClient),
    });
    expect(fullHook.result.current.isPlaceholderData).toBe(true);
    expect(fullHook.result.current.data?.title).toBe('Full Survey');
    await act(async () => {
      resolveFull({ success: true, data: fullSurvey });
    });
    await waitFor(() => expect(fullHook.result.current.isPlaceholderData).toBe(false));
    expect(fullHook.result.current.data?.id).toBe('s-full');

    let resolvePartial!: (val: unknown) => void;
    mockGetSurveyById.mockImplementation(
      () => new Promise((resolve) => { resolvePartial = resolve; })
    );
    const partialHook = renderHook(() => useSurvey('s-partial'), {
      wrapper: createProvidersWrapper(queryClient),
    });
    expect(partialHook.result.current.isPlaceholderData).toBe(false);
    expect(partialHook.result.current.data).toBeUndefined();
    await act(async () => {
      resolvePartial({ success: true, data: fullSurvey });
    });
  });
});

describe('QuestionFeedItem answered state & memoization', () => {
  it('renders Answered chip, adds Already answered to accessibilityLabel, and re-renders on flip', () => {
    const qInitial = makeFeedQuestion({ id: 'q-1', userHasResponded: false });
    const { rerender } = renderWithProviders(<QuestionFeedItem question={qInitial} testID="q-card" />);

    expect(screen.queryByText('Answered')).toBeNull();
    expect(screen.getByTestId('q-card').props.accessibilityLabel).not.toContain('Already answered');

    const qAnswered = makeFeedQuestion({ id: 'q-1', userHasResponded: true });
    rerender(<QuestionFeedItem question={qAnswered} testID="q-card" />);

    expect(screen.getByText('Answered')).toBeOnTheScreen();
    expect(screen.getByTestId('q-card').props.accessibilityLabel).toContain('Already answered');
  });
});

describe('SurveyCard ID-based handlers', () => {
  it('invokes onPressById and owner onViewResponsesById with survey id', () => {
    const onPressById = jest.fn();
    const onViewResponsesById = jest.fn();
    const survey = makeSurvey({ id: 's-42', title: 'NPS Wave 2', totalResponses: 5 });

    renderWithProviders(
      <SurveyCard
        survey={survey}
        isOwner
        onPressById={onPressById}
        onViewResponsesById={onViewResponsesById}
        testID="survey-s-42"
      />
    );

    fireEvent.press(screen.getByTestId('survey-s-42'));
    expect(onPressById).toHaveBeenCalledWith('s-42');

    fireEvent.press(screen.getByLabelText('View 5 responses for NPS Wave 2'), {
      stopPropagation: jest.fn(),
    });
    expect(onViewResponsesById).toHaveBeenCalledWith('s-42');

    fireEvent(screen.getByTestId('survey-s-42'), 'accessibilityAction', {
      nativeEvent: { actionName: 'activate' },
    });
    expect(onPressById).toHaveBeenCalledTimes(2);

    fireEvent(screen.getByTestId('survey-s-42'), 'accessibilityAction', {
      nativeEvent: { actionName: 'magicTap' },
    });
    expect(onViewResponsesById).toHaveBeenCalledTimes(2);
  });
});

describe('SurveysScreen hardening', () => {
  it('shows loading state instead of empty state on discover tab while loadingRunning is true', () => {
    useSurveyUIStore.setState({ activeTab: 'discover' });
    mockRunning.mockReturnValue(makeSurveyQuery([], { isLoading: true, data: [] }));

    renderWithProviders(<SurveysScreen />);
    expect(screen.queryByText('No surveys to discover')).toBeNull();
  });

  it('renders error alert with Retry button when active tab query errors and calls consolidated useScreenAds', () => {
    const refetchRunning = jest.fn();
    mockRunning.mockReturnValue(
      makeSurveyQuery([], {
        isError: true,
        error: new Error('Surveys backend unreachable'),
        refetch: refetchRunning,
      })
    );

    renderWithProviders(<SurveysScreen />);
    expect(screen.getByText('Unable to load surveys')).toBeOnTheScreen();
    expect(screen.getByText('Surveys backend unreachable')).toBeOnTheScreen();
    expect(mockUseScreenAds).toHaveBeenCalledWith(
      'survey',
      expect.objectContaining({ feedLimit: 8, bannerLimit: 4, featuredLimit: 3 })
    );

    fireEvent.press(screen.getByRole('button', { name: 'Retry loading surveys' }));
    expect(refetchRunning).toHaveBeenCalled();
  });

  it('includes bottom safe-area inset on tablet FAB offset', () => {
    mockIsTablet = true;
    mockBottomInset = 24;
    renderWithProviders(<SurveysScreen />);
    expect(lastSurveyFabProps?.bottomOffset).toBe(24 + SPACING.lg);
  });
});

describe('QuestionsScreen search & wizard hardening', () => {
  it('clears search immediately, passes live suggestions/resultsCount to SearchOverlay, and closes wizard', () => {
    jest.useFakeTimers();
    try {
      mockSearchQuery = 'earn';
      mockFeed.mockReturnValue(
        makeInfiniteFeedResult({
          data: {
            pages: [
              makeFeedPage(2, {
                questions: [
                  makeFeedQuestion({ id: 'q-1', text: 'How to earn points fast?' }),
                  makeFeedQuestion({ id: 'q-2', text: 'Daily reward tips', category: 'Earnings' }),
                ],
              }),
            ],
            pageParams: [1],
          },
        })
      );

      renderWithProviders(<QuestionsScreen />);
      act(() => {
        jest.advanceTimersByTime(350);
      });

      expect(mockFeed.mock.calls.some((call) => call[2] === 'earn')).toBe(true);
      expect(lastSearchOverlayProps?.suggestions).toEqual([
        'How to earn points fast?',
        'Earnings',
      ]);
      expect(lastSearchOverlayProps?.resultsCount).toBe(2);

      fireEvent.press(screen.getByText('Clear'));
      expect(mockSetSearchQuery).toHaveBeenCalledWith('');
      expect(mockFeed.mock.calls[mockFeed.mock.calls.length - 1][2]).toBe('');

      fireEvent.press(screen.getByRole('button', { name: 'Create new question' }));
      expect(lastCreateWizardProps?.visible).toBe(true);

      act(() => {
        lastCreateWizardProps?.onClose?.();
      });
      expect(lastCreateWizardProps?.visible).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('hides resultsCount while a search refetch is in flight under keepPreviousData', () => {
    jest.useFakeTimers();
    try {
      mockSearchQuery = 'reward';
      mockFeed.mockReturnValue(
        makeInfiniteFeedResult({ isLoading: false, isFetching: true })
      );
      renderWithProviders(<QuestionsScreen />);
      act(() => {
        jest.advanceTimersByTime(350);
      });
      expect(lastSearchOverlayProps?.resultsCount).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('includes bottom safe-area inset on tablet FAB wrapper', () => {
    mockIsTablet = true;
    mockBottomInset = 24;
    renderWithProviders(<QuestionsScreen />);
    const fabButton = screen.getByRole('button', { name: 'Create new question' });
    let node = fabButton.parent;
    let foundBottom: number | undefined;
    while (node) {
      const flat = StyleSheet.flatten(node.props?.style);
      if (flat && typeof flat.bottom === 'number') {
        foundBottom = flat.bottom;
        break;
      }
      node = node.parent;
    }
    expect(foundBottom).toBe(24 + SPACING.lg);
  });
});
