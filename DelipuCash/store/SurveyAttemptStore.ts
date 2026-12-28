/**
 * Survey Attempt Store - Client State for Active Survey Sessions
 * Zustand store for managing in-progress survey attempt state
 *
 * Industry best practices (Google Forms, SurveyMonkey, Typeform):
 * - Auto-save draft answers locally (survives app crash/nav away)
 * - Track progress per survey
 * - Timer tracking for completion analytics
 * - Submission guard (prevent double-submit)
 * - Pair with TanStack Query hooks for server state
 */

import { create } from 'zustand';
import { persist, createJSONStorage, devtools } from 'zustand/middleware';
import { useShallow } from 'zustand/react/shallow';
import AsyncStorage from '@react-native-async-storage/async-storage';

// ============================================================================
// TYPES
// ============================================================================

export type AnswerValue = string | number | string[];

export interface DraftAnswers {
  [questionId: string]: AnswerValue;
}

export interface SurveyAttemptDraft {
  surveyId: string;
  answers: DraftAnswers;
  currentIndex: number;
  startedAt: string;
  lastSavedAt: string;
  totalQuestions: number;
}

export type SubmissionStatus =
  | 'idle'
  | 'submitting'
  | 'submitted'
  | 'error';

export interface SurveyAttemptState {
  // Active attempt
  activeSurveyId: string | null;
  answers: DraftAnswers;
  currentQuestionIndex: number;
  totalQuestions: number;

  // Progress
  startedAt: string | null;
  lastSavedAt: string | null;

  // Submission
  submissionStatus: SubmissionStatus;
  submissionError: string | null;
  submittedReward: number | null;

  // Drafts (persisted across sessions)
  drafts: Record<string, SurveyAttemptDraft>;
}

export interface SurveyAttemptActions {
  // Session lifecycle
  startAttempt: (surveyId: string, totalQuestions: number) => void;
  resumeAttempt: (surveyId: string) => boolean;
  abandonAttempt: () => void;
  clearDraft: (surveyId: string) => void;

  // Answer management
  setAnswer: (questionId: string, value: AnswerValue) => void;
  setAnswers: (answers: DraftAnswers) => void;
  clearAnswer: (questionId: string) => void;

  // Navigation
  setCurrentIndex: (index: number) => void;
  setTotalQuestions: (total: number) => void;
  goNext: () => void;
  goPrevious: () => void;

  // Submission
  setSubmitting: () => void;
  setSubmitted: (reward: number) => void;
  setSubmissionError: (error: string) => void;
  resetSubmission: () => void;

  // Computed helpers
  getAnsweredCount: () => number;
  getProgress: () => number;
  hasDraft: (surveyId: string) => boolean;
  isAnswered: (questionId: string) => boolean;

  // Reset
  reset: () => void;
}

// ============================================================================
// INITIAL STATE
// ============================================================================

const initialState: SurveyAttemptState = {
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
};

// ============================================================================
// Debounced draft persistence — avoids AsyncStorage write per keystroke
// ============================================================================

let _draftPersistTimeout: ReturnType<typeof setTimeout> | null = null;

/** Flush any pending debounced draft write immediately (call on unmount/abandon) */
const flushDraftPersist = (set: any, get: any): void => {
  if (_draftPersistTimeout) {
    clearTimeout(_draftPersistTimeout);
    _draftPersistTimeout = null;
  }
  const state = get();
  if (state.activeSurveyId && Object.keys(state.answers).length > 0) {
    const draft: SurveyAttemptDraft = {
      surveyId: state.activeSurveyId,
      answers: state.answers,
      currentIndex: state.currentQuestionIndex,
      startedAt: state.startedAt || new Date().toISOString(),
      lastSavedAt: new Date().toISOString(),
      totalQuestions: state.totalQuestions,
    };
    set((prev: SurveyAttemptState) => ({
      drafts: { ...prev.drafts, [state.activeSurveyId!]: draft },
    }));
  }
};

// ============================================================================
// STORE
// ============================================================================

const DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const isDraftExpired = (draft: SurveyAttemptDraft): boolean => {
  const startedMs = draft.startedAt ? Date.parse(draft.startedAt) : NaN;
  return !Number.isFinite(startedMs) || Date.now() - startedMs > DRAFT_MAX_AGE_MS;
};

const clampQuestionIndex = (index: number, totalQuestions: number): number =>
  Math.max(0, Math.min(index, Math.max(0, totalQuestions - 1)));

export const useSurveyAttemptStore = create<
  SurveyAttemptState & SurveyAttemptActions
>()(
  devtools(
  persist(
    (set, get) => ({
      ...initialState,

      // ============================
      // Session lifecycle
      // ============================

      startAttempt: (surveyId, totalQuestions) => {
        const existingDraft = get().drafts[surveyId];
        const expired = Boolean(existingDraft && isDraftExpired(existingDraft));

        if (existingDraft && !expired) {
          set({
            activeSurveyId: surveyId,
            answers: existingDraft.answers,
            currentQuestionIndex: clampQuestionIndex(existingDraft.currentIndex, totalQuestions),
            totalQuestions,
            startedAt: existingDraft.startedAt,
            lastSavedAt: existingDraft.lastSavedAt,
            submissionStatus: 'idle',
            submissionError: null,
            submittedReward: null,
          });
          return;
        }

        const freshState = {
          activeSurveyId: surveyId,
          answers: {},
          currentQuestionIndex: 0,
          totalQuestions,
          startedAt: new Date().toISOString(),
          lastSavedAt: null,
          submissionStatus: 'idle' as const,
          submissionError: null,
          submittedReward: null,
        };

        if (expired) {
          set((state) => {
            const { [surveyId]: _expired, ...drafts } = state.drafts;
            return { ...freshState, drafts };
          });
        } else {
          set(freshState);
        }
      },

      resumeAttempt: (surveyId) => {
        const draft = get().drafts[surveyId];
        if (!draft) return false;

        if (isDraftExpired(draft)) {
          get().clearDraft(surveyId);
          return false;
        }

        set({
          activeSurveyId: surveyId,
          answers: draft.answers,
          currentQuestionIndex: clampQuestionIndex(draft.currentIndex, draft.totalQuestions),
          totalQuestions: draft.totalQuestions,
          startedAt: draft.startedAt,
          lastSavedAt: draft.lastSavedAt,
          submissionStatus: 'idle',
          submissionError: null,
          submittedReward: null,
        });
        return true;
      },

      abandonAttempt: () => {
        // Flush any pending debounced draft write
        flushDraftPersist(set, get);

        const state = get();
        if (state.activeSurveyId && Object.keys(state.answers).length > 0) {
          // Save draft before abandoning (flush already did this, but set final state)
          const draft: SurveyAttemptDraft = {
            surveyId: state.activeSurveyId,
            answers: state.answers,
            currentIndex: state.currentQuestionIndex,
            startedAt: state.startedAt || new Date().toISOString(),
            lastSavedAt: new Date().toISOString(),
            totalQuestions: state.totalQuestions,
          };
          set((prev) => ({
            ...initialState,
            drafts: { ...prev.drafts, [state.activeSurveyId!]: draft },
          }));
        } else {
          set({
            activeSurveyId: null,
            answers: {},
            currentQuestionIndex: 0,
            totalQuestions: 0,
            startedAt: null,
            lastSavedAt: null,
            submissionStatus: 'idle',
            submissionError: null,
            submittedReward: null,
          });
        }
      },

      clearDraft: (surveyId) => {
        set((state) => {
          const { [surveyId]: _, ...remainingDrafts } = state.drafts;
          return { drafts: remainingDrafts };
        });
      },

      // ============================
      // Answer management
      // ============================

      setAnswer: (questionId, value) => {
        const state = get();
        const newAnswers = { ...state.answers, [questionId]: value };
        const now = new Date().toISOString();

        // Immediate in-memory update (zero jank for UI)
        set({ answers: newAnswers, lastSavedAt: now });

        // Debounced draft persistence (500ms) — avoids AsyncStorage write per keystroke
        if (state.activeSurveyId) {
          if (_draftPersistTimeout) clearTimeout(_draftPersistTimeout);
          _draftPersistTimeout = setTimeout(() => {
            _draftPersistTimeout = null;
            const latest = get();
            if (!latest.activeSurveyId) return;
            const draft: SurveyAttemptDraft = {
              surveyId: latest.activeSurveyId,
              answers: latest.answers,
              currentIndex: latest.currentQuestionIndex,
              startedAt: latest.startedAt || new Date().toISOString(),
              lastSavedAt: new Date().toISOString(),
              totalQuestions: latest.totalQuestions,
            };
            set((prev: SurveyAttemptState) => ({
              drafts: { ...prev.drafts, [latest.activeSurveyId!]: draft },
            }));
          }, 500);
        }
      },

      setAnswers: (answers) => {
        set({ answers, lastSavedAt: new Date().toISOString() });
      },

      clearAnswer: (questionId) => {
        set((state) => {
          const { [questionId]: _, ...remaining } = state.answers;
          return { answers: remaining };
        });
      },

      // ============================
      // Navigation
      // ============================

      setCurrentIndex: (index) => {
        const state = get();
        if (index >= 0 && index < state.totalQuestions) {
          set({ currentQuestionIndex: index });

          // Update draft with new index
          if (state.activeSurveyId && state.drafts[state.activeSurveyId]) {
            set((prev) => ({
              drafts: {
                ...prev.drafts,
                [state.activeSurveyId!]: {
                  ...prev.drafts[state.activeSurveyId!],
                  currentIndex: index,
                },
              },
            }));
          }
        }
      },

      /**
       * Sync the active question count to the *visible* set (conditional logic
       * hides/shows questions). Navigation clamps against this, so it must track
       * what the user can actually reach — not the full upload count. Clamps the
       * current index down if it now points past the last visible question.
       */
      setTotalQuestions: (total) => {
        const state = get();
        const clampedIndex =
          total > 0 && state.currentQuestionIndex > total - 1
            ? total - 1
            : state.currentQuestionIndex;
        if (total === state.totalQuestions && clampedIndex === state.currentQuestionIndex) {
          return; // no-op — avoid spurious re-renders
        }
        set({ totalQuestions: total, currentQuestionIndex: clampedIndex });
      },

      goNext: () => {
        const { currentQuestionIndex, totalQuestions } = get();
        if (currentQuestionIndex < totalQuestions - 1) {
          get().setCurrentIndex(currentQuestionIndex + 1);
        }
      },

      goPrevious: () => {
        const { currentQuestionIndex } = get();
        if (currentQuestionIndex > 0) {
          get().setCurrentIndex(currentQuestionIndex - 1);
        }
      },

      // ============================
      // Submission
      // ============================

      setSubmitting: () => {
        set({ submissionStatus: 'submitting', submissionError: null });
      },

      setSubmitted: (reward) => {
        const state = get();
        // Clear draft on successful submission
        if (state.activeSurveyId) {
          const { [state.activeSurveyId]: _, ...remainingDrafts } = state.drafts;
          set({
            submissionStatus: 'submitted',
            submittedReward: reward,
            submissionError: null,
            drafts: remainingDrafts,
          });
        } else {
          set({
            submissionStatus: 'submitted',
            submittedReward: reward,
            submissionError: null,
          });
        }
      },

      setSubmissionError: (error) => {
        set({ submissionStatus: 'error', submissionError: error });
      },

      resetSubmission: () => {
        set({
          submissionStatus: 'idle',
          submissionError: null,
          submittedReward: null,
        });
      },

      // ============================
      // Computed helpers
      // ============================

      getAnsweredCount: () => {
        const { answers } = get();
        return Object.values(answers).filter((val) => {
          if (val === undefined || val === null) return false;
          if (typeof val === 'string') return val.trim().length > 0;
          if (typeof val === 'number') return val > 0;
          if (Array.isArray(val)) return val.length > 0;
          return false;
        }).length;
      },

      getProgress: () => {
        const state = get();
        if (state.totalQuestions === 0) return 0;
        return (state.getAnsweredCount() / state.totalQuestions) * 100;
      },

      hasDraft: (surveyId) => {
        return !!get().drafts[surveyId];
      },

      isAnswered: (questionId) => {
        const val = get().answers[questionId];
        if (val === undefined || val === null) return false;
        if (typeof val === 'string') return val.trim().length > 0;
        if (typeof val === 'number') return val > 0;
        if (Array.isArray(val)) return val.length > 0;
        return false;
      },

      reset: () => {
        if (_draftPersistTimeout) {
          clearTimeout(_draftPersistTimeout);
          _draftPersistTimeout = null;
        }
        set(initialState);
      },
    }),
    {
      name: 'survey-attempt-storage',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        // Only persist drafts across sessions
        drafts: state.drafts,
      }),
    }
  ),
  { name: 'SurveyAttemptStore', enabled: __DEV__ },
  )
);

// ============================================================================
// Atomic Selectors (stable — no new objects)
// ============================================================================

export const selectActiveSurveyId = (s: SurveyAttemptState) => s.activeSurveyId;
export const selectAnswers = (s: SurveyAttemptState) => s.answers;
export const selectCurrentIndex = (s: SurveyAttemptState) => s.currentQuestionIndex;
export const selectTotalQuestions = (s: SurveyAttemptState) => s.totalQuestions;
export const selectSubmissionStatus = (s: SurveyAttemptState) => s.submissionStatus;
export const selectSubmissionError = (s: SurveyAttemptState) => s.submissionError;
export const selectSubmittedReward = (s: SurveyAttemptState) => s.submittedReward;
export const selectDrafts = (s: SurveyAttemptState) => s.drafts;
export const selectIsSubmitting = (s: SurveyAttemptState) => s.submissionStatus === 'submitting';
export const selectStartedAt = (s: SurveyAttemptState) => s.startedAt;
export const selectLastSavedAt = (s: SurveyAttemptState) => s.lastSavedAt;

/** Reactive selector: is there an active attempt? */
export const selectHasActiveAttempt = (s: SurveyAttemptState) => s.activeSurveyId !== null;

/** Reactive selector: has the given question been answered? */
export const selectIsAnswered = (questionId: string) => (s: SurveyAttemptState) => {
  const val = s.answers[questionId];
  if (val === undefined || val === null) return false;
  if (typeof val === 'string') return val.trim().length > 0;
  if (typeof val === 'number') return val > 0;
  if (Array.isArray(val)) return val.length > 0;
  return false;
};

/** Reactive selector: does this survey have a saved draft? */
export const selectHasDraft = (surveyId: string) => (s: SurveyAttemptState) =>
  !!s.drafts[surveyId];

/** Reactive selector: count of answered questions */
export const selectAnsweredCount = (s: SurveyAttemptState) =>
  Object.values(s.answers).filter((val) => {
    if (val === undefined || val === null) return false;
    if (typeof val === 'string') return val.trim().length > 0;
    if (typeof val === 'number') return val > 0;
    if (Array.isArray(val)) return val.length > 0;
    return false;
  }).length;

/** Reactive selector: progress percentage (0-100) */
export const selectProgress = (s: SurveyAttemptState) => {
  if (s.totalQuestions === 0) return 0;
  const answered = Object.values(s.answers).filter((val) => {
    if (val === undefined || val === null) return false;
    if (typeof val === 'string') return val.trim().length > 0;
    if (typeof val === 'number') return val > 0;
    if (Array.isArray(val)) return val.length > 0;
    return false;
  }).length;
  return (answered / s.totalQuestions) * 100;
};

// ============================================================================
// Object Selectors — use with useShallow to prevent re-renders
// ============================================================================

export const selectAttemptProgress = (s: SurveyAttemptState) => ({
  current: s.currentQuestionIndex + 1,
  total: s.totalQuestions,
  answeredCount: selectAnsweredCount(s),
  percentage: selectProgress(s),
});

export const selectSubmissionState = (s: SurveyAttemptState) => ({
  status: s.submissionStatus,
  error: s.submissionError,
  reward: s.submittedReward,
  isSubmitting: s.submissionStatus === 'submitting',
  isSubmitted: s.submissionStatus === 'submitted',
});

export const selectTimingState = (s: SurveyAttemptState) => ({
  startedAt: s.startedAt,
  lastSavedAt: s.lastSavedAt,
});

// ============================================================================
// Convenience Hooks — pre-wrapped with useShallow (re-render safe)
// ============================================================================

/** Attempt progress — shallow-compared, re-render safe */
export const useAttemptProgress = () => useSurveyAttemptStore(useShallow(selectAttemptProgress));

/** Submission state — shallow-compared, re-render safe */
export const useSubmissionState = () => useSurveyAttemptStore(useShallow(selectSubmissionState));

export default useSurveyAttemptStore;
