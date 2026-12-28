import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  InputAccessoryView,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useReducedMotion } from "@/utils/accessibility";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { router, useLocalSearchParams } from "expo-router";
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Hash,
  ListChecks,
  Lock,
  MessageCircle,
  Shield,
  Star,
  ToggleLeft,
  ToggleRight,
  X,
} from "lucide-react-native";
import DateTimePicker, { DateTimePickerEvent } from "@react-native-community/datetimepicker";
import * as Haptics from "@/utils/haptics";
import { PrimaryButton } from "@/components";
import { formatCurrency, formatDuration } from "@/services";
import { useCheckSurveyAttempt, useSubmitSurvey, useSurvey } from "@/services/hooks";
import { useRewardConfig, pointsToUgx } from "@/services/configHooks";
import { useSurveyAttemptStore } from "@/store/SurveyAttemptStore";
import { useShallow } from "zustand/react/shallow";
import { UploadSurvey } from "@/types";
import { useAuth } from "@/utils/auth";
import {
  BORDER_WIDTH,
  RADIUS,
  SHADOWS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
  withAlpha,
} from "@/utils/theme";
import { evaluateConditions, getLogicSourceIds, buildLogicAnswersKey } from "@/utils/conditionalLogic";
import type { ConditionalLogicConfig } from "@/types";
import { FileUploadQuestion } from "@/components/survey/FileUploadQuestion";
import { SurveyCompletionOverlay } from "@/components/survey/SurveyCompletionOverlay";

// Unique ID for InputAccessoryView (iOS keyboard toolbar)
const INPUT_ACCESSORY_VIEW_ID = "survey-input-accessory";

type QuestionType =
  | "rating"
  | "checkbox"
  | "radio"
  | "text"
  | "paragraph"
  | "dropdown"
  | "boolean"
  | "date"
  | "time"
  | "number"
  | "file_upload";

type AnswerValue = string | number | string[];

interface ParsedOption {
  id: string;
  text: string;
}

interface BooleanLabels {
  yesLabel: string;
  noLabel: string;
}

interface NumberConstraints {
  min?: number | null;
  max?: number | null;
}

interface SurveyQuestion {
  id: string;
  text: string;
  type: QuestionType;
  required: boolean;
  options?: ParsedOption[];
  maxRating?: number;
  placeholder?: string | null;
  booleanLabels?: BooleanLabels;
  numberConstraints?: NumberConstraints;
  conditionalLogic?: ConditionalLogicConfig | null;
}

interface SurveyDisplay {
  id: string;
  title: string;
  description: string;
  rewardAmount: number;
  estimatedTime: number;
  questions: SurveyQuestion[];
}

// The option `id` IS the option text. That text is exactly what gets stored and
// submitted as the answer, and what conditional-logic rules and analytics compare
// against. The survey builder serializes options as plain text strings
// (SurveyForm.tsx) and authors branching rule values as that same text
// (ConditionalLogicEditor.tsx), and the server stores responses verbatim. Emitting a
// synthetic `opt_N` index here would make every text-based rule.value fail to match
// (utils/conditionalLogic.ts compares String(answer) === String(rule.value)) and make
// analytics charts/exports show "opt_0" instead of the option label.
const toParsedOption = (opt: unknown): ParsedOption => {
  const text =
    typeof opt === "string"
      ? opt
      : String(
          (opt as { text?: string; label?: string; value?: string }).text ??
            (opt as { label?: string }).label ??
            (opt as { value?: string }).value ??
            opt
        );
  return { id: text, text };
};

/**
 * Parse a question's serialized options ONCE and derive every per-type config
 * from the same parsed value. Replaces four helpers that each re-parsed the
 * same JSON (~5 JSON.parse per question per survey load). Semantics preserved
 * exactly per type.
 */
interface ParsedQuestionConfig {
  options: ParsedOption[];
  maxRating: number;
  booleanLabels: BooleanLabels;
  numberConstraints: NumberConstraints;
}

const parseQuestionConfig = (question: UploadSurvey): ParsedQuestionConfig => {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(question.options || "null");
  } catch {
    parsed = null;
  }
  const obj = parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as { options?: unknown[]; labels?: string[]; max?: number; min?: number; yesLabel?: string; noLabel?: string })
    : null;

  // Options: plain array, { options: [...] }, or { labels: [...] }
  let options: ParsedOption[] = [];
  if (Array.isArray(parsed)) {
    options = parsed.map(toParsedOption);
  } else if (obj) {
    if (Array.isArray(obj.options)) options = obj.options.map(toParsedOption);
    else if (Array.isArray(obj.labels)) options = obj.labels.map(toParsedOption);
  }

  // Rating scale: column max, then options.max, then labels length, then 5
  const maxRating =
    question.maxValue ||
    (obj?.max ? obj.max : Array.isArray(obj?.labels) ? obj.labels.length : 5) ||
    5;

  const booleanLabels: BooleanLabels = {
    yesLabel: obj?.yesLabel || "Yes",
    noLabel: obj?.noLabel || "No",
  };

  const numberConstraints: NumberConstraints = {
    min: obj?.min != null ? obj.min : question.minValue ?? null,
    max: obj?.max != null ? obj.max : question.maxValue ?? null,
  };

  return { options, maxRating, booleanLabels, numberConstraints };
};

const SurveyAttemptScreen = (): React.ReactElement => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { colors, statusBarStyle } = useTheme();

  // Auth state for single attempt enforcement
  const { auth } = useAuth();
  const userId = auth?.user?.id;

  // Server state
  const { data: surveyData, isLoading, isPlaceholderData, error, refetch: refetchSurvey } = useSurvey(id || "");
  const submitSurveyMutation = useSubmitSurvey();
  const scrollFrameRef = useRef<number | null>(null);

  const scheduleScrollToEnd = useCallback((animated: boolean) => {
    if (scrollFrameRef.current !== null) {
      cancelAnimationFrame(scrollFrameRef.current);
    }
    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = null;
      scrollViewRef.current?.scrollToEnd({ animated });
    });
  }, []);

  useEffect(() => {
    return () => {
      if (scrollFrameRef.current !== null) {
        cancelAnimationFrame(scrollFrameRef.current);
        scrollFrameRef.current = null;
      }
    };
  }, []);

  const {
    data: attemptStatus,
    isLoading: checkingAttempt,
    refetch: refetchAttempt,
  } = useCheckSurveyAttempt(id || "", userId);

  const { data: rewardConfig } = useRewardConfig();
  const earnLabel = useMemo(() => {
    const points = rewardConfig?.surveyCompletionPoints ?? 10;
    const ugx = rewardConfig ? pointsToUgx(points, rewardConfig) : null;
    return ugx != null ? `${points} pts (~${formatCurrency(ugx)})` : `${points} pts`;
  }, [rewardConfig]);

  const { currentQuestionIndex, answers, submissionStatus, submittedReward } = useSurveyAttemptStore(
    useShallow((s) => ({
      currentQuestionIndex: s.currentQuestionIndex,
      answers: s.answers,
      submissionStatus: s.submissionStatus,
      submittedReward: s.submittedReward,
    }))
  );
  const storeStartAttempt = useSurveyAttemptStore((s) => s.startAttempt);
  const storeSetAnswer = useSurveyAttemptStore((s) => s.setAnswer);
  const storeGoNext = useSurveyAttemptStore((s) => s.goNext);
  const storeGoPrevious = useSurveyAttemptStore((s) => s.goPrevious);
  const storeSetSubmitting = useSurveyAttemptStore((s) => s.setSubmitting);
  const storeSetSubmitted = useSurveyAttemptStore((s) => s.setSubmitted);
  const storeSetSubmissionError = useSurveyAttemptStore((s) => s.setSubmissionError);
  const storeResetSubmission = useSurveyAttemptStore((s) => s.resetSubmission);
  const storeReset = useSurveyAttemptStore((s) => s.reset);
  const storeSetCurrentIndex = useSurveyAttemptStore((s) => s.setCurrentIndex);
  const storeSetTotalQuestions = useSurveyAttemptStore((s) => s.setTotalQuestions);

  const [showReview, setShowReview] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [showDropdownModal, setShowDropdownModal] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const isReducedMotion = useReducedMotion();
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const [isFileUploading, setIsFileUploading] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);
  
  const scrollViewRef = useRef<ScrollView>(null);
  const textInputRef = useRef<TextInput>(null);

  const slideAnim = useRef(new Animated.Value(0)).current;
  const modalOpacity = useRef(new Animated.Value(0)).current;
  const modalScale = useRef(new Animated.Value(0.95)).current;


  useEffect(() => {
    setDraftRestored(false);
    return () => {
      if (useSurveyAttemptStore.getState().submissionStatus !== 'submitted') {
        useSurveyAttemptStore.getState().abandonAttempt();
      }
    };
  }, [id]);

  useEffect(() => {
    if (
      !checkingAttempt &&
      !isPlaceholderData &&
      surveyData &&
      id &&
      attemptStatus?.hasAttempted === false
    ) {
      const totalQ = surveyData.uploads?.length || 0;
      const attemptState = useSurveyAttemptStore.getState();
      const hasUnfinishedMatchingAttempt =
        attemptState.activeSurveyId === id && attemptState.submissionStatus !== 'submitted';
      if (totalQ > 0 && !hasUnfinishedMatchingAttempt) {
        storeStartAttempt(id, totalQ);
        const restoredAnswers = useSurveyAttemptStore.getState().answers;
        setDraftRestored(Object.keys(restoredAnswers).length > 0);
      }
    }
  }, [checkingAttempt, isPlaceholderData, surveyData, id, attemptStatus?.hasAttempted, storeStartAttempt]);

  useEffect(() => {
    const keyboardDidShowListener = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => {
        setIsKeyboardVisible(true);
        scheduleScrollToEnd(!isReducedMotion);
      }
    );
    const keyboardDidHideListener = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        setIsKeyboardVisible(false);
      }
    );

    return () => {
      keyboardDidShowListener.remove();
      keyboardDidHideListener.remove();
    };
  }, [isReducedMotion, scheduleScrollToEnd]);

  const survey: SurveyDisplay | null = useMemo(() => {
    if (!surveyData) return null;
    return {
      id: surveyData.id,
      title: surveyData.title,
      description: surveyData.description || "",
      rewardAmount: surveyData.rewardAmount || 0,
      estimatedTime: (surveyData.uploads?.length || 0) * 2,
      questions: (surveyData.uploads || []).map((q: UploadSurvey) => {
        const config = parseQuestionConfig(q); // one JSON.parse per question
        return {
          id: q.id,
          text: q.text,
          type: (q.type as QuestionType) || "text",
          required: q.required ?? true,
          options: config.options,
          maxRating: config.maxRating,
          placeholder: q.placeholder,
          booleanLabels: q.type === "boolean" ? config.booleanLabels : undefined,
          numberConstraints: q.type === "number" ? config.numberConstraints : undefined,
          conditionalLogic: q.conditionalLogic ?? null,
        };
      }),
    };
  }, [surveyData]);

  // Filter questions based on conditional logic — hidden questions are skipped.
  //
  // Perf: visibility depends ONLY on answers to rule-SOURCE questions, so the
  // memo is keyed on those (logicAnswersKey), not the whole answers map.
  // Previously every keystroke into ANY question re-filtered all questions and
  // re-ran every rule; now typing into a non-source question evaluates nothing.
  const logicSourceIds = useMemo(
    () => (survey ? getLogicSourceIds(survey.questions) : new Set<string>()),
    [survey]
  );
  const logicAnswersKey = useMemo(
    () => buildLogicAnswersKey(answers, logicSourceIds),
    [answers, logicSourceIds]
  );
  const visibleQuestions = useMemo(() => {
    if (!survey) return [];
    if (logicSourceIds.size === 0) return survey.questions; // no logic anywhere
    return survey.questions.filter((q) => {
      if (!q.conditionalLogic?.rules?.length) return true;
      return evaluateConditions(q.conditionalLogic, answers);
    });
    // `answers` is intentionally represented by logicAnswersKey: only the
    // rule-source answers can change the result.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [survey, logicSourceIds, logicAnswersKey]);

  // Keep the store's question count in sync with the *visible* set so navigation
  // (goNext / setCurrentIndex) clamps against questions the user can actually
  // reach. Conditional logic hides/shows questions, so the full upload count
  // would let navigation overshoot into undefined questions. This also re-clamps
  // currentQuestionIndex when the visible set shrinks.
  useEffect(() => {
    storeSetTotalQuestions(visibleQuestions.length);
  }, [visibleQuestions.length, storeSetTotalQuestions]);

  const question = visibleQuestions[currentQuestionIndex];
  const isLastQuestion = visibleQuestions.length > 0 ? currentQuestionIndex === visibleQuestions.length - 1 : false;
  const progress = visibleQuestions.length > 0 ? ((currentQuestionIndex + 1) / visibleQuestions.length) * 100 : 0;

  const getDefaultValue = (type: QuestionType): AnswerValue => {
    switch (type) {
      case "rating":
        return 0;
      case "checkbox":
        return [];
      case "radio":
      case "text":
      case "paragraph":
      case "dropdown":
      case "boolean":
      case "date":
      case "time":
      case "number":
      default:
        return "";
    }
  };

  const currentAnswer = question ? answers[question.id] ?? getDefaultValue(question.type) : "";

  const isAnswerValid = (type: QuestionType, answer: AnswerValue): boolean => {
    switch (type) {
      case "rating":
        return typeof answer === "number" && answer > 0;
      case "checkbox":
        return Array.isArray(answer) && answer.length > 0;
      case "radio":
      case "dropdown":
      case "boolean":
        return typeof answer === "string" && answer.length > 0;
      case "text":
      case "paragraph":
        return typeof answer === "string" && answer.trim().length > 0;
      case "date":
      case "time":
      case "file_upload":
        return typeof answer === "string" && answer.length > 0;
      case "number":
        return typeof answer === "string" && answer.trim().length > 0 && !isNaN(Number(answer));
      default:
        return false;
    }
  };

  const isQuestionAnswered = (): boolean => {
    if (!question) return false;
    return isAnswerValid(question.type, currentAnswer);
  };

  const answeredCount = visibleQuestions.reduce((count, q) => {
    const value = answers[q.id];
    if (value === undefined || value === null) return count;
    return isAnswerValid(q.type, value) ? count + 1 : count;
  }, 0);

  // Use store's setAnswer for auto-save
  const setAnswer = (value: AnswerValue): void => {
    if (!question) return;
    storeSetAnswer(question.id, value);
  };

  const handleNext = (): void => {
    if (!question || (question.required && !isQuestionAnswered())) return;
    // Don't advance while a file is still uploading — the answer is only recorded
    // on upload success, so leaving the question now would discard it.
    if (isFileUploading) return;

    // Haptic feedback on navigation
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    if (isLastQuestion) {
      openReviewModal();
    } else {
      storeGoNext();
    }
  };

  const handlePrevious = (): void => {
    if (currentQuestionIndex > 0) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      storeGoPrevious();
    }
  };

  const handleSubmit = (): void => {
    if (!survey || !userId) {
      Alert.alert("Error", "You must be logged in to submit a survey.");
      return;
    }

    // Guard against double-submit
    if (submissionStatus === 'submitting' || submissionStatus === 'submitted') {
      return;
    }

    // Validate all required *visible* questions are answered (hidden questions are skipped)
    const unanswered = visibleQuestions.filter(q => {
      if (!q.required) return false;
      const val = answers[q.id];
      if (val === undefined || val === null || val === '') return true;
      return !isAnswerValid(q.type, val);
    });

    if (unanswered.length > 0) {
      const firstIdx = visibleQuestions.findIndex(q => q.id === unanswered[0].id);
      const msg = `${unanswered.length} required question(s) need an answer.`;
      AccessibilityInfo.announceForAccessibility(msg);
      Alert.alert(
        "Incomplete Survey",
        `${msg} Tap OK to go to the first unanswered question.`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "OK",
            onPress: () => {
              if (showReview) closeReviewModal();
              if (firstIdx >= 0) storeSetCurrentIndex(firstIdx);
            },
          },
        ]
      );
      return;
    }

    storeSetSubmitting();

    submitSurveyMutation.mutate(
      { surveyId: survey.id, responses: answers },
      {
        onSuccess: (data) => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          storeSetSubmitted(data.pointsAwarded || data.reward || 0);
          closeReviewModal();
          setShowSuccess(true);
        },
        onError: (err) => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
          const message = err.message || "Failed to submit survey. Please try again.";
          
          // Check for already attempted error
          if (message.toLowerCase().includes('already completed') || message.toLowerCase().includes('already attempted')) {
            storeSetSubmissionError(message);
            closeReviewModal();
            Alert.alert(
              "Already Completed",
              "You have already completed this survey. Only one attempt per user is allowed.",
              [{ text: "OK", onPress: () => router.back() }]
            );
          } else {
            storeSetSubmissionError(message);
            Alert.alert("Submission Failed", message, [
              { text: "Try Again", onPress: () => storeResetSubmission() },
              { text: "Cancel", style: "cancel" },
            ]);
          }
        },
      }
    );
  };

  const openReviewModal = (): void => {
    setShowReview(true);
    modalOpacity.setValue(0);
    modalScale.setValue(0.95);
    Animated.parallel([
      Animated.timing(modalOpacity, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
        easing: Easing.out(Easing.cubic),
      }),
      Animated.spring(modalScale, {
        toValue: 1,
        useNativeDriver: true,
        damping: 14,
        stiffness: 140,
      }),
    ]).start();
  };

  const closeReviewModal = (): void => {
    Animated.parallel([
      Animated.timing(modalOpacity, {
        toValue: 0,
        duration: 160,
        useNativeDriver: true,
      }),
      Animated.timing(modalScale, {
        toValue: 0.95,
        duration: 160,
        useNativeDriver: true,
      }),
    ]).start(() => setShowReview(false));
  };

  useEffect(() => {
    const duration = isReducedMotion ? 0 : 220;
    slideAnim.setValue(isReducedMotion ? 0 : 24);
    Animated.timing(slideAnim, {
      toValue: 0,
      duration,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    if (visibleQuestions.length > 0) {
      AccessibilityInfo.announceForAccessibility(
        `Question ${currentQuestionIndex + 1} of ${visibleQuestions.length}`,
      );
    }
  }, [currentQuestionIndex, visibleQuestions.length, slideAnim, isReducedMotion]);

  // Dismiss keyboard helper
  const dismissKeyboard = useCallback(() => {
    Keyboard.dismiss();
  }, []);

  // ============================================================================
  // SUCCESS STATE — Enhanced completion overlay with celebration + smart CTAs
  // ============================================================================
  if (showSuccess) {
    return (
      <SurveyCompletionOverlay
        visible={showSuccess}
        pointsEarned={submittedReward ?? 0}
        completedSurveyId={id || ''}
        onBackToSurveys={() => {
          storeReset();
          router.back();
        }}
      />
    );
  }

  if (isLoading || checkingAttempt || isPlaceholderData) {
    return (
      <View style={[styles.stateContainer, { backgroundColor: colors.background }]}>
        <StatusBar style={statusBarStyle} />
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.stateText, { color: colors.textMuted }]}>
          {checkingAttempt ? "Checking eligibility..." : "Loading survey..."}
        </Text>
      </View>
    );
  }

  // Already attempted state - Single attempt enforcement
  if (attemptStatus?.hasAttempted) {
    return (
      <View style={[styles.stateContainer, { backgroundColor: colors.background }]}>
        <StatusBar style={statusBarStyle} />
        <View style={[styles.alreadyAttemptedIcon, { backgroundColor: withAlpha(colors.warning, 0.12) }]}>
          <Lock size={48} color={colors.warning} strokeWidth={1.5} />
        </View>
        <Text style={[styles.stateTitle, { color: colors.text }]}>Already Completed</Text>
        <Text style={[styles.stateText, { color: colors.textMuted, textAlign: 'center', maxWidth: 280 }]}>
          You have already completed this survey. Each survey can only be attempted once per user.
        </Text>
        {attemptStatus.attemptedAt && (
          <View style={[styles.attemptedDateBadge, { backgroundColor: withAlpha(colors.textMuted, 0.1) }]}>
            <Clock size={14} color={colors.textMuted} strokeWidth={1.5} />
            <Text style={[styles.attemptedDateText, { color: colors.textMuted }]}>
              Completed on {new Date(attemptStatus.attemptedAt).toLocaleDateString()}
            </Text>
          </View>
        )}
        <PrimaryButton 
          title="Browse Other Surveys" 
          onPress={() => router.back()} 
          style={{ marginTop: SPACING.xl }}
          accessibilityLabel="Go back to browse other surveys"
        />
      </View>
    );
  }

  if (error || !survey || survey.questions.length === 0) {
    return (
      <View style={[styles.stateContainer, { backgroundColor: colors.background }]}>
        <StatusBar style={statusBarStyle} />
        <FileText size={48} color={colors.textMuted} strokeWidth={1.5} />
        <Text style={[styles.stateTitle, { color: colors.text }]}>Survey unavailable</Text>
        <Text style={[styles.stateText, { color: colors.textMuted }]}>We could not load this survey right now.</Text>
        <View style={{ flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.lg }}>
          <PrimaryButton
            title="Retry"
            onPress={() => {
              refetchSurvey();
              refetchAttempt();
            }}
            accessibilityLabel="Retry loading survey"
          />
          <PrimaryButton
            title="Go back"
            variant="secondary"
            onPress={() => router.back()}
          />
        </View>
      </View>
    );
  }

  const renderOption = (option: ParsedOption): React.ReactElement => {
    if (!question) return <></>;

    if (question.type === "radio") {
      const isSelected = currentAnswer === option.id;
      return (
        <TouchableOpacity
          key={option.id}
          style={[
            styles.optionCard,
            {
              borderColor: isSelected ? colors.primary : colors.border,
              backgroundColor: isSelected ? withAlpha(colors.primary, 0.12) : colors.card,
            },
            isSelected && SHADOWS.sm,
          ]}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            setAnswer(option.id);
          }}
          accessibilityRole="radio"
          accessibilityState={{ checked: isSelected }}
          accessibilityLabel={option.text}
          accessibilityHint={isSelected ? 'Selected' : 'Double tap to select'}
        >
          <View
            style={[
              styles.radioOuter,
              { borderColor: isSelected ? colors.primary : colors.textMuted },
            ]}
          >
            {isSelected && <View style={[styles.radioInner, { backgroundColor: colors.primary }]} />}
          </View>
          <Text style={[styles.optionText, { color: colors.text }]}>{option.text}</Text>
        </TouchableOpacity>
      );
    }

    if (question.type === "checkbox") {
      const selected = Array.isArray(currentAnswer) && currentAnswer.includes(option.id);
      const toggle = (): void => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        const current = Array.isArray(currentAnswer) ? currentAnswer : [];
        const next = selected ? current.filter((id) => id !== option.id) : [...current, option.id];
        setAnswer(next);
      };

      return (
        <TouchableOpacity
          key={option.id}
          style={[
            styles.optionCard,
            {
              borderColor: selected ? colors.primary : colors.border,
              backgroundColor: selected ? withAlpha(colors.primary, 0.12) : colors.card,
            },
          ]}
          onPress={toggle}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: selected }}
          accessibilityLabel={option.text}
          accessibilityHint={selected ? 'Checked. Double tap to uncheck' : 'Double tap to check'}
        >
          <View
            style={[
              styles.checkbox,
              {
                borderColor: selected ? colors.primary : colors.textMuted,
                backgroundColor: selected ? colors.primary : "transparent",
              },
            ]}
          >
            {selected && <CheckCircle2 size={14} color={colors.primaryText} strokeWidth={2} />}
          </View>
          <Text style={[styles.optionText, { color: colors.text }]}>{option.text}</Text>
        </TouchableOpacity>
      );
    }

    return <></>;
  };

  const renderQuestionBody = (): React.ReactNode => {
    if (!question) return null;

    switch (question.type) {
      case "radio":
      case "checkbox":
        return (
          <View style={styles.optionList}>
            {(question.options || []).map(renderOption)}
          </View>
        );

      case "dropdown": {
        const selectedOption = (question.options || []).find(o => o.id === currentAnswer);
        return (
          <View>
            <TouchableOpacity
              style={[
                styles.dropdownTrigger,
                {
                  backgroundColor: colors.card,
                  borderColor: selectedOption ? colors.primary : colors.border,
                },
              ]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                setShowDropdownModal(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Select option for: ${question.text}`}
              accessibilityHint={selectedOption ? `Selected: ${selectedOption.text}` : "Double tap to open options"}
            >
              <Text
                style={[
                  styles.dropdownText,
                  { color: selectedOption ? colors.text : colors.textMuted },
                ]}
              >
                {selectedOption ? selectedOption.text : (question.placeholder || "Select an option")}
              </Text>
              <ChevronDown size={20} color={colors.textMuted} />
            </TouchableOpacity>

            <Modal visible={showDropdownModal} transparent animationType={isReducedMotion ? "none" : "fade"} statusBarTranslucent navigationBarTranslucent>
              <TouchableOpacity
                style={[styles.dropdownOverlay, { backgroundColor: colors.backdrop }]}
                activeOpacity={1}
                onPress={() => setShowDropdownModal(false)}
              >
                <View style={[styles.dropdownSheet, { backgroundColor: colors.card }]}>
                  <View style={styles.dropdownHeader}>
                    <Text style={[styles.dropdownTitle, { color: colors.text }]}>Select an option</Text>
                    <TouchableOpacity
                      onPress={() => setShowDropdownModal(false)}
                      style={styles.dropdownClose}
                      accessibilityLabel="Close dropdown"
                    >
                      <X size={20} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                  <ScrollView style={styles.dropdownList}>
                    {(question.options || []).map(opt => {
                      const isSelected = currentAnswer === opt.id;
                      return (
                        <TouchableOpacity
                          key={opt.id}
                          style={[
                            styles.dropdownItem,
                            { borderBottomColor: colors.border },
                            isSelected && { backgroundColor: withAlpha(colors.primary, 0.1) },
                          ]}
                          onPress={() => {
                            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                            setAnswer(opt.id);
                            setShowDropdownModal(false);
                          }}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: isSelected }}
                        >
                          <Text style={[styles.dropdownItemText, { color: colors.text }]}>{opt.text}</Text>
                          {isSelected && <CheckCircle2 size={18} color={colors.primary} />}
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              </TouchableOpacity>
            </Modal>
          </View>
        );
      }

      case "boolean": {
        const labels = question.booleanLabels || { yesLabel: "Yes", noLabel: "No" };
        const value = typeof currentAnswer === "string" ? currentAnswer : "";
        return (
          <View style={styles.booleanRow}>
            <TouchableOpacity
              style={[
                styles.booleanButton,
                {
                  borderColor: value === "true" ? colors.primary : colors.border,
                  backgroundColor: value === "true" ? withAlpha(colors.primary, 0.12) : colors.card,
                },
              ]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                setAnswer("true");
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: value === "true" }}
              accessibilityLabel={labels.yesLabel}
            >
              <ToggleRight
                size={24}
                color={value === "true" ? colors.primary : colors.textMuted}
              />
              <Text style={[styles.booleanLabel, { color: value === "true" ? colors.primary : colors.text }]}>
                {labels.yesLabel}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.booleanButton,
                {
                  borderColor: value === "false" ? colors.primary : colors.border,
                  backgroundColor: value === "false" ? withAlpha(colors.primary, 0.12) : colors.card,
                },
              ]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                setAnswer("false");
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: value === "false" }}
              accessibilityLabel={labels.noLabel}
            >
              <ToggleLeft
                size={24}
                color={value === "false" ? colors.primary : colors.textMuted}
              />
              <Text style={[styles.booleanLabel, { color: value === "false" ? colors.primary : colors.text }]}>
                {labels.noLabel}
              </Text>
            </TouchableOpacity>
          </View>
        );
      }

      case "date": {
        const dateValue = typeof currentAnswer === "string" && currentAnswer ? new Date(currentAnswer) : new Date();
        const hasValue = typeof currentAnswer === "string" && currentAnswer.length > 0;
        return (
          <View>
            <TouchableOpacity
              style={[
                styles.dateTimeTrigger,
                {
                  backgroundColor: colors.card,
                  borderColor: hasValue ? colors.primary : colors.border,
                },
              ]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                setShowDatePicker(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Pick date for: ${question.text}`}
              accessibilityHint={hasValue ? `Selected: ${currentAnswer}` : "Double tap to pick a date"}
            >
              <Calendar size={20} color={hasValue ? colors.primary : colors.textMuted} />
              <Text style={[styles.dateTimeText, { color: hasValue ? colors.text : colors.textMuted }]}>
                {hasValue ? new Date(currentAnswer as string).toLocaleDateString() : (question.placeholder || "Select a date")}
              </Text>
            </TouchableOpacity>
            {showDatePicker && (
              <DateTimePicker
                value={dateValue}
                mode="date"
                display={Platform.OS === "ios" ? "spinner" : "default"}
                onChange={(_event: DateTimePickerEvent, selectedDate?: Date) => {
                  setShowDatePicker(Platform.OS === "ios");
                  if (selectedDate) {
                    setAnswer(selectedDate.toISOString().split("T")[0]);
                  }
                }}
              />
            )}
          </View>
        );
      }

      case "time": {
        const timeValue = typeof currentAnswer === "string" && currentAnswer
          ? (() => { const [h, m] = currentAnswer.split(":"); const d = new Date(); d.setHours(Number(h), Number(m)); return d; })()
          : new Date();
        const hasValue = typeof currentAnswer === "string" && currentAnswer.length > 0;
        return (
          <View>
            <TouchableOpacity
              style={[
                styles.dateTimeTrigger,
                {
                  backgroundColor: colors.card,
                  borderColor: hasValue ? colors.primary : colors.border,
                },
              ]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                setShowTimePicker(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Pick time for: ${question.text}`}
              accessibilityHint={hasValue ? `Selected: ${currentAnswer}` : "Double tap to pick a time"}
            >
              <Clock size={20} color={hasValue ? colors.primary : colors.textMuted} />
              <Text style={[styles.dateTimeText, { color: hasValue ? colors.text : colors.textMuted }]}>
                {hasValue ? (currentAnswer as string) : (question.placeholder || "Select a time")}
              </Text>
            </TouchableOpacity>
            {showTimePicker && (
              <DateTimePicker
                value={timeValue}
                mode="time"
                display={Platform.OS === "ios" ? "spinner" : "default"}
                onChange={(_event: DateTimePickerEvent, selectedTime?: Date) => {
                  setShowTimePicker(Platform.OS === "ios");
                  if (selectedTime) {
                    const h = String(selectedTime.getHours()).padStart(2, "0");
                    const m = String(selectedTime.getMinutes()).padStart(2, "0");
                    setAnswer(`${h}:${m}`);
                  }
                }}
              />
            )}
          </View>
        );
      }

      case "number": {
        const constraints = question.numberConstraints || {};
        const numValue = typeof currentAnswer === "string" ? currentAnswer : "";
        return (
          <View style={styles.textFieldWrapper}>
            <TextInput
              ref={textInputRef}
              style={[
                styles.textInput,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  color: colors.text,
                  minHeight: 52,
                },
              ]}
              placeholder={question.placeholder || "Enter a number"}
              placeholderTextColor={colors.textMuted}
              keyboardType="numeric"
              value={numValue}
              onChangeText={(text) => {
                // Allow only numeric input (digits, minus, decimal)
                const cleaned = text.replace(/[^0-9.\-]/g, "");
                setAnswer(cleaned);
              }}
              accessibilityLabel={`Number input for: ${question.text}`}
              accessibilityHint={
                constraints.min != null && constraints.max != null
                  ? `Enter a number between ${constraints.min} and ${constraints.max}`
                  : "Enter a numeric value"
              }
              inputAccessoryViewID={Platform.OS === "ios" ? INPUT_ACCESSORY_VIEW_ID : undefined}
              returnKeyType="done"
              onFocus={() => scheduleScrollToEnd(!isReducedMotion)}
            />
            {(constraints.min != null || constraints.max != null) && (
              <View style={styles.helperRow}>
                <Hash size={16} color={colors.textMuted} strokeWidth={1.5} />
                <Text style={[styles.helperText, { color: colors.textMuted }]}>
                  {constraints.min != null && constraints.max != null
                    ? `Range: ${constraints.min} – ${constraints.max}`
                    : constraints.min != null
                      ? `Minimum: ${constraints.min}`
                      : `Maximum: ${constraints.max}`}
                </Text>
              </View>
            )}
          </View>
        );
      }

      case "rating": {
        const max = question.maxRating || 5;
        const value = typeof currentAnswer === "number" ? currentAnswer : 0;
        return (
          <View style={styles.ratingRow}>
            {Array.from({ length: max }).map((_, index) => {
              const level = index + 1;
              const active = value >= level;
              return (
                <TouchableOpacity
                  key={level}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                    setAnswer(level);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Rate ${level} of ${max} stars`}
                  accessibilityHint={active ? 'Currently selected' : 'Double tap to rate'}
                  style={styles.ratingStar}
                  activeOpacity={0.7}
                >
                  <Star
                    size={32}
                    color={active ? colors.warning : colors.textMuted}
                    fill={active ? colors.warning : "transparent"}
                    strokeWidth={1.4}
                  />
                </TouchableOpacity>
              );
            })}
          </View>
        );
      }

      case "paragraph":
        return (
          <View style={styles.textFieldWrapper}>
            <TextInput
              ref={textInputRef}
              style={[
                styles.textInput,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  color: colors.text,
                  minHeight: 160,
                },
              ]}
              placeholder={question.placeholder || "Write your detailed response..."}
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={6}
              textAlignVertical="top"
              value={typeof currentAnswer === "string" ? currentAnswer : ""}
              onChangeText={(text) => setAnswer(text)}
              accessibilityLabel={`Long answer for: ${question.text}`}
              accessibilityHint="Enter your detailed text response"
              inputAccessoryViewID={Platform.OS === "ios" ? INPUT_ACCESSORY_VIEW_ID : undefined}
              returnKeyType="done"
              blurOnSubmit={false}
              onFocus={() => scheduleScrollToEnd(!isReducedMotion)}
            />
            <View style={styles.helperRow}>
              <MessageCircle size={16} color={colors.textMuted} strokeWidth={1.5} />
              <Text style={[styles.helperText, { color: colors.textMuted }]}>
                Share as much detail as you&apos;d like.
              </Text>
            </View>
          </View>
        );

      case "file_upload":
        return (
          <FileUploadQuestion
            surveyId={survey.id}
            questionId={question.id}
            currentFileId={typeof currentAnswer === "string" ? currentAnswer : null}
            onFileUploaded={(fileId) => setAnswer(fileId)}
            onFileDeleted={() => setAnswer("")}
            onUploadingChange={setIsFileUploading}
          />
        );

      case "text":
      default:
        return (
          <View style={styles.textFieldWrapper}>
            <TextInput
              ref={textInputRef}
              style={[
                styles.textInput,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              placeholder={question.placeholder || "Type your answer"}
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              value={typeof currentAnswer === "string" ? currentAnswer : ""}
              onChangeText={(text) => setAnswer(text)}
              accessibilityLabel={`Answer for: ${question.text}`}
              accessibilityHint="Enter your text response"
              inputAccessoryViewID={Platform.OS === 'ios' ? INPUT_ACCESSORY_VIEW_ID : undefined}
              returnKeyType="done"
              blurOnSubmit={false}
              onFocus={() => scheduleScrollToEnd(!isReducedMotion)}
            />
            <View style={styles.helperRow}>
              <MessageCircle size={16} color={colors.textMuted} strokeWidth={1.5} />
              <Text style={[styles.helperText, { color: colors.textMuted }]}>Short, clear answers work best.</Text>
            </View>
          </View>
        );
    }
  };

  return (
    <KeyboardAvoidingView 
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
    >
      <StatusBar style={statusBarStyle} />

      <ScrollView
        ref={scrollViewRef}
        style={styles.scroll}
        contentContainerStyle={{ 
          paddingBottom: insets.bottom + SPACING["4xl"] + (isKeyboardVisible ? 100 : 0) 
        }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
      >
        <View
          style={[
            styles.hero,
            {
              paddingTop: insets.top + SPACING.lg,
              backgroundColor: withAlpha(colors.primary, 0.08),
              borderBottomColor: withAlpha(colors.primary, 0.1),
            },
          ]}
        >
          <View style={styles.heroTopRow}>
            <TouchableOpacity
              style={[
                styles.iconButton,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <ChevronLeft size={18} color={colors.text} strokeWidth={1.6} />
            </TouchableOpacity>

            <View style={styles.heroChips}>
              <View style={[styles.metaChip, { backgroundColor: withAlpha(colors.primary, 0.16) }]}>
                <Shield size={14} color={colors.primary} strokeWidth={1.5} />
                <Text style={[styles.metaText, { color: colors.primary }]}>Secure response</Text>
              </View>
              <View style={[styles.metaChip, { backgroundColor: withAlpha(colors.textMuted, 0.1) }]}>
                <Clock size={14} color={colors.text} strokeWidth={1.5} />
                <Text style={[styles.metaText, { color: colors.text }]}>~{formatDuration(survey.estimatedTime)}</Text>
              </View>
              {draftRestored && answeredCount > 0 && (
                <View style={[styles.metaChip, { backgroundColor: withAlpha(colors.success, 0.14) }]}>
                  <CheckCircle2 size={14} color={colors.success} strokeWidth={1.8} />
                  <Text style={[styles.metaText, { color: colors.success }]}>Draft restored</Text>
                </View>
              )}
            </View>
          </View>

          <Text style={[styles.surveyTitle, { color: colors.text }]}>{survey.title}</Text>
          {survey.description ? (
            <Text style={[styles.surveyDescription, { color: colors.textMuted }]}>{survey.description}</Text>
          ) : null}

          <View style={styles.rewardRow}>
            <View style={[styles.rewardPill, { backgroundColor: colors.card, borderColor: withAlpha(colors.primary, 0.2) }]}>
              <CheckCircle2 size={16} color={colors.primary} strokeWidth={1.5} />
              <Text style={[styles.rewardText, { color: colors.primary }]}>Earn {earnLabel}</Text>
            </View>
            <View style={[styles.rewardPill, { backgroundColor: colors.card, borderColor: withAlpha(colors.textMuted, 0.25) }]}>
              <ListChecks size={16} color={colors.text} strokeWidth={1.5} />
              <Text style={[styles.rewardText, { color: colors.text }]}>Questions: {visibleQuestions.length}</Text>
            </View>
          </View>
        </View>

        <View
          style={[styles.progressContainer, { backgroundColor: colors.card, borderColor: colors.border }]}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`Question ${currentQuestionIndex + 1} of ${visibleQuestions.length}`}
          accessibilityValue={{ min: 0, max: 100, now: Math.round(progress) }}
        >
          <View style={[styles.progressTrack, { backgroundColor: withAlpha(colors.textMuted, 0.12) }]}>
            <View style={[styles.progressFill, { backgroundColor: colors.primary, width: `${progress}%` }]} />
          </View>
          <Text style={[styles.progressLabel, { color: colors.textMuted }]}>Question {currentQuestionIndex + 1} of {visibleQuestions.length}</Text>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: SPACING.base, gap: SPACING.sm, marginBottom: SPACING.lg }}
        >
          {visibleQuestions.map((q, idx) => {
            const value = answers[q.id];
            const answered = value !== undefined && value !== null && isAnswerValid(q.type, value);

            return (
              <TouchableOpacity
                key={q.id}
                onPress={() => storeSetCurrentIndex(idx)}
                style={[
                  styles.stepChip,
                  {
                    borderColor: idx === currentQuestionIndex ? colors.primary : colors.border,
                    backgroundColor: idx === currentQuestionIndex ? withAlpha(colors.primary, 0.16) : colors.card,
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Go to question ${idx + 1}`}
              >
                <Text style={[styles.stepNumber, { color: idx === currentQuestionIndex ? colors.primary : colors.text }]}>
                  {idx + 1}
                </Text>
                <View style={[styles.stepStatus, { backgroundColor: answered ? withAlpha(colors.primary, 0.8) : withAlpha(colors.textMuted, 0.15) }]} />
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <Animated.View
          style={[
            styles.questionCard,
            {
              backgroundColor: colors.card,
              borderColor: withAlpha(colors.border, 0.7),
              shadowColor: withAlpha(colors.text, 0.1),
              transform: [{ translateY: slideAnim }],
            },
          ]}
        >
          <View style={styles.questionHeader}>
            <View style={[styles.questionBadge, { backgroundColor: withAlpha(colors.primary, 0.14) }]}>
              <Text style={[styles.questionBadgeText, { color: colors.primary }]}>Question {currentQuestionIndex + 1}</Text>
            </View>
            {question?.required && (
              <View style={[styles.requiredPill, { backgroundColor: withAlpha(colors.error, 0.12) }]}>
                <Text style={[styles.requiredText, { color: colors.error }]}>Required</Text>
              </View>
            )}
          </View>

          <Text style={[styles.questionTitle, { color: colors.text }]}>{question?.text}</Text>
          {question && !question.required && (
            <Text style={[styles.optionalBadge, { color: colors.textMuted }]}>(Optional)</Text>
          )}
          <View style={styles.helperRow}>
            <MessageCircle size={16} color={colors.textMuted} strokeWidth={1.5} />
            <Text style={[styles.helperText, { color: colors.textMuted }]}>Answer thoughtfully to unlock rewards.</Text>
          </View>

          {renderQuestionBody()}
        </Animated.View>
      </ScrollView>

      <View
        style={[
          styles.navBar,
          {
            paddingBottom: insets.bottom + SPACING.sm,
            borderTopColor: colors.border,
            backgroundColor: colors.card,
          },
        ]}
      >
        {currentQuestionIndex > 0 && (
          <PrimaryButton
            title="Previous"
            variant="outline"
            onPress={handlePrevious}
            style={styles.navButton}
            leftIcon={<ChevronLeft size={16} color={colors.text} strokeWidth={1.5} />}
          />
        )}
        <PrimaryButton
          title={isLastQuestion ? "Review & Submit" : "Next"}
          onPress={handleNext}
          disabled={(question?.required && !isQuestionAnswered()) || submissionStatus === 'submitting' || isFileUploading}
          loading={submissionStatus === 'submitting' && isLastQuestion}
          style={styles.navButton}
          rightIcon={!isLastQuestion ? <ChevronRight size={16} color={colors.primaryText} strokeWidth={1.5} /> : <CheckCircle2 size={16} color={colors.primaryText} strokeWidth={1.5} />}
        />
      </View>

      <Modal transparent visible={showReview} animationType="none" onRequestClose={closeReviewModal} statusBarTranslucent navigationBarTranslucent>
        <Animated.View
          style={[
            styles.modalOverlay,
            { backgroundColor: "rgba(0,0,0,0.4)", opacity: modalOpacity },
          ]}
        >
          <Animated.View
            style={[
              styles.modalCard,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                transform: [{ scale: modalScale }],
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <View style={[styles.modalIcon, { backgroundColor: withAlpha(colors.primary, 0.18) }]}>
                <ListChecks size={22} color={colors.primary} strokeWidth={1.6} />
              </View>
              <View style={styles.modalHeaderText}>
                <Text style={[styles.modalTitle, { color: colors.text }]}>Review your responses</Text>
                <Text style={[styles.modalSubtitle, { color: colors.textMuted }]}>Answered {answeredCount} of {survey.questions.length} questions</Text>
              </View>
            </View>

            <View style={[styles.modalStats, { backgroundColor: withAlpha(colors.text, 0.04) }]}>
              <View style={styles.modalStatRow}>
                <Clock size={18} color={colors.text} strokeWidth={1.5} />
                <Text style={[styles.modalStatText, { color: colors.text }]}>Estimated time left ~ {formatDuration(Math.max(survey.questions.length - currentQuestionIndex - 1, 0) * 2)}</Text>
              </View>
              <View style={styles.modalStatRow}>
                <CheckCircle2 size={18} color={colors.primary} strokeWidth={1.5} />
                <Text style={[styles.modalStatText, { color: colors.text }]}>Earn on completion: {earnLabel}</Text>
              </View>
            </View>

            <View style={styles.modalButtons}>
              <PrimaryButton
                title="Submit now"
                onPress={handleSubmit}
                loading={submissionStatus === 'submitting'}
                disabled={submissionStatus === 'submitting'}
                rightIcon={<CheckCircle2 size={16} color={colors.primaryText} strokeWidth={1.5} />}
                accessibilityLabel="Submit survey responses"
              />
              <PrimaryButton
                title="Keep editing"
                variant="outline"
                onPress={closeReviewModal}
                leftIcon={<X size={16} color={colors.text} strokeWidth={1.5} />}
                accessibilityLabel="Continue editing responses"
              />
            </View>
          </Animated.View>
        </Animated.View>
      </Modal>

      {/* iOS Keyboard Accessory View for better scroll accessibility */}
      {Platform.OS === 'ios' && (
        <InputAccessoryView nativeID={INPUT_ACCESSORY_VIEW_ID}>
          <View 
            style={[
              styles.keyboardAccessory, 
              { 
                backgroundColor: colors.card,
                borderTopColor: colors.border,
              }
            ]}
          >
            <TouchableOpacity 
              onPress={dismissKeyboard}
              style={styles.keyboardDismissButton}
              accessibilityRole="button"
              accessibilityLabel="Dismiss keyboard"
            >
              <ChevronDown size={20} color={colors.textMuted} strokeWidth={1.5} />
              <Text style={[styles.keyboardDismissText, { color: colors.textMuted }]}>
                Done
              </Text>
            </TouchableOpacity>
          </View>
        </InputAccessoryView>
      )}
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  hero: {
    paddingHorizontal: SPACING.base,
    paddingBottom: SPACING.lg,
    borderBottomWidth: BORDER_WIDTH.hairline,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.md,
    gap: SPACING.base,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.full,
    borderWidth: BORDER_WIDTH.thin,
    alignItems: "center",
    justifyContent: "center",
    ...SHADOWS.sm,
  },
  heroChips: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  metaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.full,
  },
  metaText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  surveyTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize["4xl"],
    letterSpacing: -0.3,
    marginBottom: SPACING.xs,
  },
  surveyDescription: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
    lineHeight: TYPOGRAPHY.fontSize.base * TYPOGRAPHY.lineHeight.relaxed,
  },
  rewardRow: {
    flexDirection: "row",
    gap: SPACING.sm,
    marginTop: SPACING.md,
  },
  rewardPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.full,
    borderWidth: BORDER_WIDTH.thin,
  },
  rewardText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  progressContainer: {
    marginHorizontal: SPACING.base,
    marginTop: SPACING.lg,
    padding: SPACING.base,
    borderRadius: RADIUS.xl,
    borderWidth: BORDER_WIDTH.hairline,
    ...SHADOWS.sm,
  },
  progressTrack: {
    height: 10,
    borderRadius: RADIUS.full,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: RADIUS.full,
  },
  progressLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginTop: SPACING.xs,
    textAlign: "center",
  },
  stepChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.full,
    borderWidth: BORDER_WIDTH.thin,
    minHeight: 44,
    minWidth: 44,
    justifyContent: "center",
  },
  stepNumber: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.md,
  },
  stepStatus: {
    width: 20,
    height: 6,
    borderRadius: RADIUS.full,
  },
  questionCard: {
    marginHorizontal: SPACING.base,
    padding: SPACING.xl,
    borderRadius: RADIUS['2xl'],
    borderWidth: BORDER_WIDTH.hairline,
    ...SHADOWS.md,
  },
  questionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.sm,
  },
  questionBadge: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.full,
  },
  questionBadgeText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  requiredPill: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.full,
  },
  requiredText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  questionTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize["3xl"],
    letterSpacing: -0.2,
    lineHeight: TYPOGRAPHY.fontSize["3xl"] * TYPOGRAPHY.lineHeight.relaxed,
    marginBottom: SPACING.sm,
  },
  helperRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    marginBottom: SPACING.md,
  },
  helperText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  optionList: {
    gap: SPACING.sm,
  },
  optionCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    paddingHorizontal: SPACING.base,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.xl,
    borderWidth: BORDER_WIDTH.thin,
    minHeight: 52,
  },
  optionText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.lg,
    flex: 1,
  },
  radioOuter: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: BORDER_WIDTH.base,
    alignItems: "center",
    justifyContent: "center",
  },
  radioInner: {
    width: 13,
    height: 13,
    borderRadius: 7,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.base,
    alignItems: "center",
    justifyContent: "center",
  },
  ratingRow: {
    flexDirection: "row",
    gap: SPACING.sm,
    justifyContent: "center",
    paddingVertical: SPACING.md,
  },
  ratingStar: {
    padding: SPACING.sm,
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  textFieldWrapper: {
    gap: SPACING.sm,
  },
  textInput: {
    borderRadius: RADIUS.xl,
    borderWidth: BORDER_WIDTH.thin,
    padding: SPACING.md,
    minHeight: 130,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.lg,
  },
  navBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    gap: SPACING.sm,
    paddingHorizontal: SPACING.base,
    paddingTop: SPACING.md,
    borderTopWidth: BORDER_WIDTH.hairline,
    ...SHADOWS.lg,
  },
  navButton: {
    flex: 1,
  },
  modalOverlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: SPACING.base,
  },
  modalCard: {
    width: "100%",
    borderRadius: RADIUS['2xl'],
    padding: SPACING.xl,
    borderWidth: BORDER_WIDTH.hairline,
    ...SHADOWS.lg,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  modalIcon: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  modalHeaderText: {
    flex: 1,
    gap: SPACING.xs,
  },
  modalTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize["2xl"],
    letterSpacing: -0.2,
  },
  modalSubtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  modalStats: {
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    gap: SPACING.sm,
    marginBottom: SPACING.lg,
    // backgroundColor applied inline: withAlpha(colors.text, 0.04) (theme-aware tint)
  },
  modalStatRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  modalStatText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  modalButtons: {
    gap: SPACING.sm,
  },
  stateContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  stateText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
    textAlign: "center",
  },
  stateTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize["2xl"],
    letterSpacing: -0.2,
  },
  // Already attempted state styles
  alreadyAttemptedIcon: {
    width: 88,
    height: 88,
    borderRadius: RADIUS["2xl"],
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SPACING.md,
  },
  attemptedDateBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.full,
    marginTop: SPACING.sm,
  },
  attemptedDateText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  // Optional badge
  optionalBadge: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontStyle: "italic",
    marginBottom: SPACING.xs,
  },
  // Dropdown styles
  dropdownTrigger: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.xl,
    borderWidth: BORDER_WIDTH.thin,
    minHeight: 52,
  },
  dropdownText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.lg,
    flex: 1,
  },
  dropdownOverlay: {
    flex: 1,
    // backgroundColor applied inline: colors.backdrop (theme-aware scrim)
    justifyContent: "flex-end",
  },
  dropdownSheet: {
    borderTopLeftRadius: RADIUS["2xl"],
    borderTopRightRadius: RADIUS["2xl"],
    maxHeight: "60%",
    ...SHADOWS.lg,
  },
  dropdownHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: SPACING.base,
    borderBottomWidth: BORDER_WIDTH.hairline,
  },
  dropdownTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xl,
  },
  dropdownClose: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  dropdownList: {
    paddingHorizontal: SPACING.base,
  },
  dropdownItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: SPACING.md,
    borderBottomWidth: BORDER_WIDTH.hairline,
    minHeight: 52,
  },
  dropdownItemText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.lg,
    flex: 1,
  },
  // Boolean styles
  booleanRow: {
    flexDirection: "row",
    gap: SPACING.md,
  },
  booleanButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.sm,
    paddingVertical: SPACING.lg,
    borderRadius: RADIUS.xl,
    borderWidth: BORDER_WIDTH.thin,
    minHeight: 64,
  },
  booleanLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.lg,
  },
  // Date/Time trigger styles
  dateTimeTrigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.xl,
    borderWidth: BORDER_WIDTH.thin,
    minHeight: 52,
  },
  dateTimeText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.lg,
    flex: 1,
  },
  // Keyboard accessory styles for iOS
  keyboardAccessory: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    paddingHorizontal: SPACING.base,
    paddingVertical: SPACING.sm,
    borderTopWidth: BORDER_WIDTH.hairline,
  },
  keyboardDismissButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  keyboardDismissText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
});

export default SurveyAttemptScreen;
