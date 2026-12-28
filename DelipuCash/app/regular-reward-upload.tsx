/**
 * Regular Reward Upload Screen — 3-step wizard
 * Admin-only screen for creating regular (non-instant) reward questions.
 *
 * Steps:
 * 1. Question & Answers — question text, options, correct answer selector
 * 2. Rewards — reward amount/points sync, optional expiry days, optional max winners
 * 3. Review — read-only preview with edit links
 */

import { PrimaryButton, SectionHeader } from "@/components";
import {
  WizardStepIndicator,
  WizardScreenHeader,
  WizardFooter,
  OptionInputGroup,
  CorrectAnswerSelector,
  RewardAmountWithDefault,
  ReviewRow,
  reviewStyles,
  buildOptionsPayload,
  optionIndexToKey,
  QuestionTypePicker,
  AcceptedAnswersInput,
  TextInputOptionsEditor,
  buildTextInputOptionsPayload,
} from "@/components/reward";
import type { WizardStep } from "@/components/reward";
import { useCreateRewardQuestion } from "@/services/hooks";
import { canManageRewards } from "@/utils/permissions";
import type { RewardQuestionType, AnswerMatchMode } from "@/types";
import { triggerHaptic } from "@/utils/quiz-utils";
import { useToast } from "@/components/ui/Toast";
import { useReducedMotion } from "@/utils/accessibility";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import {
  BORDER_WIDTH,
  COMPONENT_SIZE,
  ICON_SIZE,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
  withAlpha,
} from "@/utils/theme";
import useUser from "@/utils/useUser";
import { router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import {
  CheckCircle2,
  Coins,
  Edit3,
  Eye,
  HelpCircle,
} from "lucide-react-native";
import React, { useState, useCallback, useRef, useEffect, useMemo } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Animated, { SlideInRight, SlideOutLeft } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  useRewardConfig,
  pointsToUgx,
  ugxToPoints,
} from "@/services/configHooks";

// ============================================================================
// CONSTANTS
// ============================================================================

const STEPS: WizardStep[] = [
  { id: "question", title: "Question", icon: HelpCircle },
  { id: "rewards", title: "Rewards", icon: Coins },
  { id: "review", title: "Review", icon: Eye },
];

const MAX_QUESTION_LENGTH = 2000;
const MIN_QUESTION_LENGTH = 10;

// ============================================================================
// SCREEN
// ============================================================================

export default function RegularRewardUploadScreen(): React.ReactElement {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const { isTablet, contentMaxWidth } = useResponsiveLayout();
  const { colors, statusBarStyle } = useTheme();
  const { data: user, loading: userLoading } = useUser();
  const createQuestion = useCreateRewardQuestion();
  const { showToast } = useToast();
  const { data: rewardConfig, isLoading: configLoading } = useRewardConfig();
  const submitDebounceRef = useRef(false);
  const navigateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRef = useRef<ScrollView>(null);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (navigateTimerRef.current) clearTimeout(navigateTimerRef.current);
    };
  }, []);

  // Wizard state
  const [currentStep, setCurrentStep] = useState(0);

  // Form state
  const [questionType, setQuestionType] = useState<RewardQuestionType>("multiple_choice");
  const [questionText, setQuestionText] = useState("");
  const [options, setOptions] = useState<[string, string, string, string]>(["", "", "", ""]);
  const [correctAnswerIndex, setCorrectAnswerIndex] = useState(-1);
  const [acceptedAnswers, setAcceptedAnswers] = useState("");
  const [matchMode, setMatchMode] = useState<AnswerMatchMode>("case_insensitive");
  const [textPlaceholder, setTextPlaceholder] = useState("");
  const [textHint, setTextHint] = useState("");
  const [textMaxLength, setTextMaxLength] = useState("");
  const [useDefaultReward, setUseDefaultReward] = useState(true);
  const [rewardAmount, setRewardAmount] = useState("");
  const [rewardPoints, setRewardPoints] = useState("");
  const isSyncingRef = useRef(false);
  const [expiryDays, setExpiryDays] = useState("");
  const [maxWinners, setMaxWinners] = useState("");

  // Bidirectional sync: UGX ↔ Points using config-driven rate
  const effectiveConfig = useMemo(
    () =>
      rewardConfig ?? {
        surveyCompletionPoints: 10,
        pointsToCashNumerator: 2000,
        pointsToCashDenominator: 50,
        minWithdrawalPoints: 50,
        defaultRegularRewardAmount: 200,
        defaultInstantRewardAmount: 500,
        referralBonusPoints: 60,
      },
    [rewardConfig],
  );

  const handleRewardAmountChange = useCallback((text: string) => {
    setRewardAmount(text);
    if (isSyncingRef.current) return;
    isSyncingRef.current = true;
    const ugx = parseFloat(text);
    setRewardPoints(Number.isNaN(ugx) || ugx <= 0 ? "" : String(ugxToPoints(ugx, effectiveConfig)));
    isSyncingRef.current = false;
  }, [effectiveConfig]);

  const handleRewardPointsChange = useCallback((text: string) => {
    setRewardPoints(text);
    if (isSyncingRef.current) return;
    isSyncingRef.current = true;
    const pts = parseFloat(text);
    setRewardAmount(Number.isNaN(pts) || pts <= 0 ? "" : String(pointsToUgx(pts, effectiveConfig)));
    isSyncingRef.current = false;
  }, [effectiveConfig]);

  const handleOptionChange = useCallback((index: number, value: string) => {
    setOptions((prev) => {
      const next = [...prev] as [string, string, string, string];
      next[index] = value;
      return next;
    });
  }, []);

  // Reset type-specific fields when questionType changes to prevent stale data
  const prevQuestionTypeRef = useRef(questionType);
  useEffect(() => {
    if (prevQuestionTypeRef.current === questionType) return;
    prevQuestionTypeRef.current = questionType;
    if (questionType === "text_input") {
      setOptions(["", "", "", ""]);
      setCorrectAnswerIndex(-1);
    } else {
      setAcceptedAnswers("");
      setMatchMode("case_insensitive");
      setTextPlaceholder("");
      setTextHint("");
      setTextMaxLength("");
    }
  }, [questionType]);

  // ── Default reward toggle ──────────────────────────────────────────────

  const defaultRegularAmount = effectiveConfig.defaultRegularRewardAmount;
  const defaultRegularPoints = useMemo(
    () => ugxToPoints(defaultRegularAmount, effectiveConfig),
    [effectiveConfig, defaultRegularAmount],
  );

  const handleDefaultToggle = useCallback(
    (useDefault: boolean) => {
      setUseDefaultReward(useDefault);
      if (!useDefault && !rewardAmount.trim()) {
        // Pre-fill custom fields from the default
        handleRewardAmountChange(String(defaultRegularAmount));
      }
    },
    [defaultRegularAmount, rewardAmount, handleRewardAmountChange],
  );

  // ── Validation ──────────────────────────────────────────────────────────

  const validateStep = useCallback((step: number): boolean => {
    switch (step) {
      case 0: {
        const trimmed = questionText.trim();
        if (!trimmed) {
          triggerHaptic("warning");
          showToast({ message: "Question text is required", type: "warning" });
          return false;
        }
        if (trimmed.length < MIN_QUESTION_LENGTH) {
          triggerHaptic("warning");
          showToast({
            message: `Question must be at least ${MIN_QUESTION_LENGTH} characters`,
            type: "warning",
          });
          return false;
        }
        if (questionType === "text_input") {
          const parsed = acceptedAnswers.split("|").map((a) => a.trim()).filter((a) => a.length > 0);
          if (parsed.length < 1) {
            triggerHaptic("warning");
            showToast({ message: "At least 1 accepted answer is required", type: "warning" });
            return false;
          }
          if (parsed.length > 20) {
            triggerHaptic("warning");
            showToast({ message: "Maximum 20 accepted answers allowed", type: "warning" });
            return false;
          }
          const uniqueAnswers = new Set(parsed.map((a) => a.toLowerCase()));
          if (uniqueAnswers.size !== parsed.length) {
            triggerHaptic("warning");
            showToast({ message: "Duplicate accepted answers detected. Remove duplicates to continue.", type: "warning" });
            return false;
          }
        } else {
          const filledOpts = options.filter((o) => o.trim().length > 0);
          if (filledOpts.length < 2) {
            triggerHaptic("warning");
            showToast({
              message: "At least 2 options are required",
              type: "warning",
            });
            return false;
          }
          const uniqueOpts = new Set(filledOpts.map((o) => o.trim().toLowerCase()));
          if (uniqueOpts.size !== filledOpts.length) {
            triggerHaptic("warning");
            showToast({ message: "Duplicate options detected. Each option must be unique.", type: "warning" });
            return false;
          }
          if (correctAnswerIndex < 0 || !options[correctAnswerIndex]?.trim()) {
            triggerHaptic("warning");
            showToast({
              message: "Please select the correct answer",
              type: "warning",
            });
            return false;
          }
        }
        return true;
      }
      case 1: {
        if (!useDefaultReward) {
          const rewardRaw = rewardAmount.trim();
          const parsedReward = Number(rewardRaw);
          if (!/^\d+$/.test(rewardRaw) || !Number.isSafeInteger(parsedReward) || parsedReward < 1 || parsedReward > 1_000_000) {
            triggerHaptic("warning");
            showToast({
              message: "Reward amount must be a whole number between 1 and 1,000,000 UGX",
              type: "warning",
            });
            return false;
          }
        }
        if (expiryDays.trim()) {
          const expiryRaw = expiryDays.trim();
          const parsed = Number(expiryRaw);
          if (!/^\d+$/.test(expiryRaw) || parsed < 1 || parsed > 365) {
            triggerHaptic("warning");
            showToast({
              message: "Expiry must be a whole number between 1 and 365 days",
              type: "warning",
            });
            return false;
          }
        }
        if (maxWinners.trim()) {
          const winnersRaw = maxWinners.trim();
          const parsed = Number(winnersRaw);
          if (!/^\d+$/.test(winnersRaw) || parsed < 1 || parsed > 10) {
            triggerHaptic("warning");
            showToast({
              message: "Max winners must be a whole number between 1 and 10",
              type: "warning",
            });
            return false;
          }
        }
        return true;
      }
      default:
        return true;
    }
  }, [questionText, questionType, options, correctAnswerIndex, acceptedAnswers, useDefaultReward, rewardAmount, expiryDays, maxWinners, showToast]);

  // ── Form reset ─────────────────────────────────────────────────────────

  const resetForm = useCallback(() => {
    setQuestionType("multiple_choice");
    setQuestionText("");
    setOptions(["", "", "", ""]);
    setCorrectAnswerIndex(-1);
    setAcceptedAnswers("");
    setMatchMode("case_insensitive");
    setTextPlaceholder("");
    setTextHint("");
    setTextMaxLength("");
    setUseDefaultReward(true);
    setRewardAmount("");
    setRewardPoints("");
    setExpiryDays("");
    setMaxWinners("");
    setCurrentStep(0);
  }, []);

  // ── Submit ──────────────────────────────────────────────────────────────

  const handleSubmit = useCallback(async () => {
    if (!validateStep(0) || !validateStep(1)) return;
    if (submitDebounceRef.current || createQuestion.isPending) return;
    submitDebounceRef.current = true;

    if (!user) {
      triggerHaptic("error");
      showToast({
        message: "User not found. Please log in again.",
        type: "error",
      });
      submitDebounceRef.current = false;
      return;
    }

    const parsedReward = useDefaultReward ? 0 : Number(rewardAmount.trim());
    const parsedExpiryDays = expiryDays.trim() ? Number(expiryDays.trim()) : undefined;
    const expiryTime = parsedExpiryDays
      ? new Date(Date.now() + parsedExpiryDays * 24 * 60 * 60 * 1000).toISOString()
      : undefined;
    const parsedMaxWinners = maxWinners.trim() ? Number(maxWinners.trim()) : undefined;

    const isTextInput = questionType === "text_input";
    const optionsPayload = isTextInput
      ? buildTextInputOptionsPayload(textPlaceholder, textHint, textMaxLength)
      : buildOptionsPayload(options);
    const correctAnswerValue = isTextInput
      ? acceptedAnswers.trim()
      : optionIndexToKey(correctAnswerIndex);

    try {
      await createQuestion.mutateAsync({
        text: questionText.trim(),
        options: optionsPayload,
        correctAnswer: correctAnswerValue,
        rewardAmount: parsedReward,
        expiryTime,
        isInstantReward: false,
        maxWinners: parsedMaxWinners,
        questionType,
        matchMode,
      });

      triggerHaptic("success");
      showToast({
        message: "Reward question created successfully!",
        type: "success",
        duration: 4000,
      });
      resetForm();
      navigateTimerRef.current = setTimeout(() => router.back(), 2000);
    } catch (error) {
      triggerHaptic("error");
      showToast({
        message:
          error instanceof Error ? error.message : "Failed to create question",
        type: "error",
      });
    } finally {
      submitDebounceRef.current = false;
    }
  }, [user, questionType, questionText, options, correctAnswerIndex, acceptedAnswers, matchMode, textPlaceholder, textHint, textMaxLength, useDefaultReward, rewardAmount, expiryDays, maxWinners, createQuestion, showToast, resetForm, validateStep]);

  // ── Navigation ──────────────────────────────────────────────────────────

  const handleNext = useCallback(() => {
    if (currentStep === STEPS.length - 1) {
      handleSubmit();
      return;
    }
    if (!validateStep(currentStep)) return;
    triggerHaptic("light");
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    setCurrentStep((s) => s + 1);
  }, [currentStep, validateStep, handleSubmit]);

  const handleBack = useCallback(() => {
    if (currentStep === 0) {
      router.back();
      return;
    }
    triggerHaptic("light");
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    setCurrentStep((s) => s - 1);
  }, [currentStep]);

  const handleStepPress = useCallback((step: number) => {
    // Only validate when jumping forward — back jumps are always allowed
    if (step > currentStep) {
      for (let i = currentStep; i < step; i++) {
        if (!validateStep(i)) return;
      }
    }
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    setCurrentStep(step);
  }, [currentStep, validateStep]);

  // ── Derived values ──────────────────────────────────────────────────────

  const conversionHint = `${effectiveConfig.pointsToCashDenominator} points = ${effectiveConfig.pointsToCashNumerator.toLocaleString()} UGX`;

  const isAdmin = canManageRewards(user?.role);

  if (userLoading) {
    return (
      <View style={[styles.container, styles.accessDeniedContainer, { backgroundColor: colors.background }]}>
        <StatusBar style={statusBarStyle} />
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!isAdmin) {
    return (
      <View style={[styles.container, styles.accessDeniedContainer, { backgroundColor: colors.background }]}>
        <StatusBar style={statusBarStyle} />
        <Text style={[styles.accessDeniedTitle, { color: colors.text }]}>Access Denied</Text>
        <Text style={[styles.accessDeniedSubtitle, { color: colors.textMuted }]}>
          Only administrators and moderators can create reward questions.
        </Text>
        <PrimaryButton title="Go Back" onPress={() => router.back()} style={{ marginTop: SPACING.lg }} />
      </View>
    );
  }

  // ── Step content renderers ──────────────────────────────────────────────

  const renderStep = () => {
    switch (currentStep) {
      case 0:
        return renderQuestionStep();
      case 1:
        return renderRewardsStep();
      case 2:
        return renderReviewStep();
      default:
        return null;
    }
  };

  const renderQuestionStep = () => (
    <Animated.View
      entering={reduceMotion ? undefined : SlideInRight}
      exiting={reduceMotion ? undefined : SlideOutLeft}
      key="step-0"
    >
      <SectionHeader
        title="Question & Answers"
        subtitle="Create a reward question"
        icon={<HelpCircle size={ICON_SIZE.sm} color={colors.primary} strokeWidth={1.5} />}
      />

      <QuestionTypePicker selectedType={questionType} onSelect={setQuestionType} />

      <View style={styles.formGroup}>
        <Text style={[styles.label, { color: colors.text }]}>Question Text *</Text>
        <TextInput
          style={[
            styles.uploadInput,
            styles.multilineInput,
            {
              color: colors.text,
              borderColor: colors.border,
              backgroundColor: colors.card,
            },
          ]}
          placeholder="Enter the question (min 10 characters)"
          placeholderTextColor={colors.textMuted}
          value={questionText}
          onChangeText={setQuestionText}
          multiline
          numberOfLines={4}
          textAlignVertical="top"
          maxLength={MAX_QUESTION_LENGTH}
          accessibilityLabel="Question text input"
          accessibilityHint="Enter the question text for the reward"
        />
        <Text
          style={[
            styles.charCounter,
            {
              color:
                questionText.length > MAX_QUESTION_LENGTH * 0.9
                  ? colors.error
                  : colors.textMuted,
            },
          ]}
        >
          {questionText.length}/{MAX_QUESTION_LENGTH}
        </Text>
      </View>

      {questionType === "multiple_choice" ? (
        <>
          <SectionHeader
            title="Answer Options"
            subtitle="Provide 2-4 multiple choice options"
            icon={<CheckCircle2 size={ICON_SIZE.sm} color={colors.success} strokeWidth={1.5} />}
          />
          <OptionInputGroup options={options} onChangeOption={handleOptionChange} />

          <View style={styles.formGroup}>
            <Text style={[styles.label, { color: colors.text }]}>Correct Answer *</Text>
            <CorrectAnswerSelector
              options={options}
              selectedIndex={correctAnswerIndex}
              onSelect={setCorrectAnswerIndex}
            />
          </View>
        </>
      ) : (
        <>
          <SectionHeader
            title="Accepted Answers"
            subtitle="Define the correct answer(s) users must type"
            icon={<CheckCircle2 size={ICON_SIZE.sm} color={colors.success} strokeWidth={1.5} />}
          />
          <AcceptedAnswersInput
            value={acceptedAnswers}
            onChange={setAcceptedAnswers}
            matchMode={matchMode}
            onMatchModeChange={setMatchMode}
          />
          <TextInputOptionsEditor
            placeholder={textPlaceholder}
            hint={textHint}
            maxLength={textMaxLength}
            onPlaceholderChange={setTextPlaceholder}
            onHintChange={setTextHint}
            onMaxLengthChange={setTextMaxLength}
          />
        </>
      )}
    </Animated.View>
  );

  const renderRewardsStep = () => (
    <Animated.View
      entering={reduceMotion ? undefined : SlideInRight}
      exiting={reduceMotion ? undefined : SlideOutLeft}
      key="step-1"
    >
      <SectionHeader
        title="Reward Settings"
        subtitle="Configure reward amount and optional limits"
        icon={<Coins size={ICON_SIZE.sm} color={colors.warning} strokeWidth={1.5} />}
      />

      <RewardAmountWithDefault
        useDefault={useDefaultReward}
        onToggle={handleDefaultToggle}
        defaultAmount={defaultRegularAmount}
        defaultPoints={defaultRegularPoints}
        rewardAmount={rewardAmount}
        rewardPoints={rewardPoints}
        onAmountChange={handleRewardAmountChange}
        onPointsChange={handleRewardPointsChange}
        conversionHint={conversionHint}
        isLoading={configLoading}
      />

      <View style={styles.formRow}>
        <View style={[styles.formGroup, { flex: 1, marginRight: SPACING.xs }]}>
          <Text style={[styles.label, { color: colors.text }]}>Expiry (days)</Text>
          <TextInput
            style={[
              styles.uploadInput,
              {
                color: colors.text,
                borderColor: colors.border,
                backgroundColor: colors.card,
              },
            ]}
            placeholder="No expiry"
            placeholderTextColor={colors.textMuted}
            value={expiryDays}
            onChangeText={setExpiryDays}
            keyboardType="numeric"
            accessibilityLabel="Expiry in days (optional)"
          />
        </View>
        <View style={[styles.formGroup, { flex: 1, marginLeft: SPACING.xs }]}>
          <Text style={[styles.label, { color: colors.text }]}>Max Winners (1-10)</Text>
          <TextInput
            style={[
              styles.uploadInput,
              {
                color: colors.text,
                borderColor: colors.border,
                backgroundColor: colors.card,
              },
            ]}
            placeholder="Default (2)"
            placeholderTextColor={colors.textMuted}
            value={maxWinners}
            onChangeText={setMaxWinners}
            keyboardType="numeric"
            accessibilityLabel="Maximum number of winners (1 to 10, defaults to 2)"
          />
        </View>
      </View>
    </Animated.View>
  );

  const renderReviewStep = () => {
    const isTextInput = questionType === "text_input";
    const correctKey = isTextInput ? "" : optionIndexToKey(correctAnswerIndex);
    const optionsMap = isTextInput ? {} : buildOptionsPayload(options);
    const parsedReward = useDefaultReward ? defaultRegularAmount : (parseFloat(rewardAmount) || 0);
    const parsedAccepted = isTextInput
      ? acceptedAnswers.split("|").map((a) => a.trim()).filter((a) => a.length > 0)
      : [];

    return (
      <Animated.View
        entering={reduceMotion ? undefined : SlideInRight}
        exiting={reduceMotion ? undefined : SlideOutLeft}
        key="step-2"
      >
        <SectionHeader
          title="Review"
          subtitle="Confirm all details before submitting"
          icon={<Eye size={ICON_SIZE.sm} color={colors.primary} strokeWidth={1.5} />}
        />

        {/* Question section */}
        <View style={[reviewStyles.reviewCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={reviewStyles.reviewCardHeader}>
            <Text style={[reviewStyles.reviewCardTitle, { color: colors.textMuted }]}>Question & Answers</Text>
            <Pressable
              onPress={() => handleStepPress(0)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Edit question and answers"
            >
              <Edit3 size={14} color={colors.primary} />
            </Pressable>
          </View>
          <ReviewRow label="Type" value={isTextInput ? "Type Answer" : "Multiple Choice"} />
          <Text style={[reviewStyles.reviewText, { color: colors.text, marginBottom: SPACING.sm }]}>
            {questionText.trim()}
          </Text>
          {isTextInput ? (
            <>
              <Text style={[reviewStyles.reviewCardTitle, { color: colors.textMuted, marginBottom: SPACING.xs }]}>
                ACCEPTED ANSWERS
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACING.xs }}>
                {parsedAccepted.map((answer, i) => (
                  <View
                    key={`${answer}-${i}`}
                    style={{
                      paddingHorizontal: SPACING.sm,
                      paddingVertical: SPACING.xs,
                      borderRadius: RADIUS.full,
                      backgroundColor: withAlpha(colors.success, 0.1),
                    }}
                  >
                    <Text style={{ color: colors.success, fontSize: TYPOGRAPHY.fontSize.sm, fontFamily: TYPOGRAPHY.fontFamily.medium }}>
                      {answer}
                    </Text>
                  </View>
                ))}
              </View>
              <ReviewRow label="Match Mode" value={matchMode === "exact" ? "Exact Match" : "Ignore Case"} />
              {textPlaceholder.trim() ? <ReviewRow label="Placeholder" value={textPlaceholder.trim()} /> : null}
              {textHint.trim() ? <ReviewRow label="Hint" value={textHint.trim()} /> : null}
              {textMaxLength.trim() ? <ReviewRow label="Max Length" value={textMaxLength.trim()} /> : null}
            </>
          ) : (
            Object.entries(optionsMap).map(([key, text]) => (
              <View key={key} style={reviewStyles.reviewOptionRow}>
                <Text
                  style={[
                    reviewStyles.reviewOptionKey,
                    {
                      color: key === correctKey ? colors.success : colors.textMuted,
                      fontFamily:
                        key === correctKey
                          ? TYPOGRAPHY.fontFamily.bold
                          : TYPOGRAPHY.fontFamily.medium,
                    },
                  ]}
                >
                  {key}.
                </Text>
                <Text
                  style={[
                    reviewStyles.reviewOptionText,
                    {
                      color: key === correctKey ? colors.success : colors.text,
                    },
                  ]}
                >
                  {text}
                  {key === correctKey ? " ✓" : ""}
                </Text>
              </View>
            ))
          )}
        </View>

        {/* Rewards section */}
        <View style={[reviewStyles.reviewCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={reviewStyles.reviewCardHeader}>
            <Text style={[reviewStyles.reviewCardTitle, { color: colors.textMuted }]}>Rewards</Text>
            <Pressable
              onPress={() => handleStepPress(1)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Edit rewards"
            >
              <Edit3 size={14} color={colors.primary} />
            </Pressable>
          </View>
          <ReviewRow
            label="Reward"
            value={
              useDefaultReward
                ? `${parsedReward.toLocaleString()} UGX (default)`
                : `${parsedReward.toLocaleString()} UGX (custom)`
            }
          />
          <ReviewRow
            label="Points"
            value={
              useDefaultReward
                ? `${defaultRegularPoints} points`
                : `${ugxToPoints(parsedReward, effectiveConfig)} points`
            }
          />
          <ReviewRow
            label="Expiry"
            value={expiryDays.trim() ? `${expiryDays} days` : "No expiry"}
          />
          <ReviewRow
            label="Max Winners"
            value={maxWinners.trim() ? maxWinners : "Default (2)"}
          />
        </View>
      </Animated.View>
    );
  };

  // ── Render ──────────────────────────────────────────────────────────────

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar style={statusBarStyle} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior="padding"
        keyboardVerticalOffset={0}
      >
        <ScrollView
          ref={scrollRef}
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingTop: insets.top + SPACING.lg,
              paddingBottom: SPACING["2xl"],
            },
            isTablet && { maxWidth: contentMaxWidth, width: "100%", alignSelf: "center" },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <WizardScreenHeader
            title="Create Regular Reward"
            onBack={() => router.back()}
          />
          <WizardStepIndicator
            steps={STEPS}
            currentStep={currentStep}
            onStepPress={handleStepPress}
          />
          <View style={styles.stepContent}>{renderStep()}</View>
        </ScrollView>

        <View style={{ paddingBottom: insets.bottom }}>
          <WizardFooter
            currentStep={currentStep}
            totalSteps={STEPS.length}
            onBack={handleBack}
            onNext={handleNext}
            isSubmitting={createQuestion.isPending}
            submitLabel="Create Reward"
          />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

// ============================================================================
// STYLES
// ============================================================================

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: SPACING.lg,
  },
  stepContent: {
    marginTop: SPACING.md,
  },
  formGroup: {
    marginBottom: SPACING.md,
  },
  formRow: {
    flexDirection: "row",
    marginBottom: SPACING.md,
  },
  label: {
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    marginBottom: SPACING.xs,
  },
  uploadInput: {
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    fontSize: TYPOGRAPHY.fontSize.base,
    minHeight: COMPONENT_SIZE.input.medium,
  },
  multilineInput: {
    minHeight: COMPONENT_SIZE.input.medium * 2,
    paddingTop: SPACING.md,
  },
  charCounter: {
    fontSize: TYPOGRAPHY.fontSize.xs,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    textAlign: "right",
    marginTop: SPACING.xs,
  },

  // Access denied
  accessDeniedContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: SPACING["2xl"],
  },
  accessDeniedTitle: {
    fontSize: TYPOGRAPHY.fontSize.xl,
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    marginBottom: SPACING.sm,
  },
  accessDeniedSubtitle: {
    fontSize: TYPOGRAPHY.fontSize.base,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    textAlign: "center",
    lineHeight: TYPOGRAPHY.fontSize.base * 1.5,
  },
});
