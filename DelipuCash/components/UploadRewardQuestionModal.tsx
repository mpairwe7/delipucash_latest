import React, { useState, useRef } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { X } from "lucide-react-native";
import { FormInput } from "./FormInput";
import { PrimaryButton } from "./PrimaryButton";
import { buildOptionsPayload, optionIndexToKey } from "./reward";
import { useToast } from "./ui/Toast";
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
import { useReducedMotion } from "@/utils/accessibility";
import { triggerHaptic } from "@/utils/quiz-utils";
import { useCreateRewardQuestion } from "@/services/hooks";
import useUser from "@/utils/useUser";

interface UploadRewardQuestionModalProps {
  visible: boolean;
  onClose: () => void;
}

const UG_PHONE_REGEX = /^(\+?256|0)(7[05678]|39)\d{7}$/;

export function UploadRewardQuestionModal({
  visible,
  onClose,
}: UploadRewardQuestionModalProps): React.ReactElement {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const { data: user } = useUser();
  const createQuestion = useCreateRewardQuestion();
  const { showToast } = useToast();
  const submitDebounceRef = useRef(false);

  const [formData, setFormData] = useState({
    text: "",
    option1: "",
    option2: "",
    option3: "",
    option4: "",
    correctAnswer: "",
    rewardAmount: "",
    maxWinners: "2",
    expiryHours: "24",
    paymentProvider: "MTN" as "MTN" | "AIRTEL",
    phoneNumber: "",
  });

  const [errors, setErrors] = useState<Record<string, string>>({});

  const resolveCorrectAnswerKey = (): string | null => {
    const raw = formData.correctAnswer.trim();
    if (!raw) return null;
    const rawOptions = [formData.option1, formData.option2, formData.option3, formData.option4];
    const entries = rawOptions
      .map((opt, idx) => ({ text: opt.trim(), key: optionIndexToKey(idx) }))
      .filter((o) => o.text.length > 0);
    const lower = raw.toLowerCase();
    const byKey = entries.find((e) => e.key.toLowerCase() === lower);
    if (byKey) return byKey.key;
    const byValue = entries.find((e) => e.text.toLowerCase() === lower);
    return byValue ? byValue.key : null;
  };

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!formData.text.trim() || formData.text.trim().length < 10) {
      newErrors.text = "Question text must be at least 10 characters";
    }

    const filledOptions = [formData.option1, formData.option2, formData.option3, formData.option4]
      .map((o) => o.trim())
      .filter(Boolean);
    if (filledOptions.length < 2) {
      newErrors.options = "At least 2 options are required";
    } else if (new Set(filledOptions.map((o) => o.toLowerCase())).size !== filledOptions.length) {
      newErrors.options = "Options must be unique";
    }

    if (!formData.correctAnswer.trim()) {
      newErrors.correctAnswer = "Correct answer is required";
    } else if (!resolveCorrectAnswerKey()) {
      newErrors.correctAnswer = "Correct answer must match one of the options (or key A–D)";
    }

    const rewardRaw = formData.rewardAmount.trim();
    const rewardAmount = Number(rewardRaw);
    if (!/^\d+$/.test(rewardRaw) || !Number.isSafeInteger(rewardAmount) || rewardAmount < 1 || rewardAmount > 1_000_000) {
      newErrors.rewardAmount = "Enter a whole UGX amount between 1 and 1,000,000";
    }

    const maxWinnersRaw = formData.maxWinners.trim();
    const maxWinners = Number(maxWinnersRaw);
    if (!/^\d+$/.test(maxWinnersRaw) || maxWinners < 1 || maxWinners > 10) {
      newErrors.maxWinners = "Max winners must be between 1 and 10";
    }

    const expiryRaw = formData.expiryHours.trim();
    const expiryHours = Number(expiryRaw);
    if (!/^\d+$/.test(expiryRaw) || expiryHours < 1 || expiryHours > 168) {
      newErrors.expiryHours = "Expiry hours must be between 1 and 168";
    }

    if (!formData.paymentProvider) {
      newErrors.paymentProvider = "Payment provider is required";
    }

    const cleanedPhone = formData.phoneNumber.replace(/[\s-]/g, "");
    if (!UG_PHONE_REGEX.test(cleanedPhone)) {
      newErrors.phoneNumber = "Enter a valid Uganda phone number (e.g. 0770000000)";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const updateFormField = <K extends keyof typeof formData>(
    field: K,
    value: (typeof formData)[K],
    errorKey?: string,
  ) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    const key = errorKey ?? String(field);
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const resetAndClose = () => {
    setFormData({
      text: "",
      option1: "",
      option2: "",
      option3: "",
      option4: "",
      correctAnswer: "",
      rewardAmount: "",
      maxWinners: "2",
      expiryHours: "24",
      paymentProvider: "MTN",
      phoneNumber: "",
    });
    setErrors({});
    onClose();
  };

  const handleClose = () => {
    if (createQuestion.isPending || submitDebounceRef.current) return;
    resetAndClose();
  };

  const handleSubmit = async () => {
    if (!validateForm()) {
      triggerHaptic('warning');
      return;
    }
    if (submitDebounceRef.current || createQuestion.isPending) return;

    if (!user) {
      triggerHaptic('error');
      showToast({ message: 'User not found. Please log in again.', type: 'error' });
      return;
    }

    const correctKey = resolveCorrectAnswerKey();
    if (!correctKey) {
      triggerHaptic('warning');
      return;
    }

    const optionsPayload = buildOptionsPayload([
      formData.option1,
      formData.option2,
      formData.option3,
      formData.option4,
    ]);
    const expiryTime = new Date(Date.now() + Number(formData.expiryHours.trim()) * 60 * 60 * 1000).toISOString();

    triggerHaptic('medium');
    submitDebounceRef.current = true;

    try {
      await createQuestion.mutateAsync({
        text: formData.text.trim(),
        options: optionsPayload,
        correctAnswer: correctKey,
        rewardAmount: Number(formData.rewardAmount.trim()),
        expiryTime,
        isInstantReward: true,
        maxWinners: Number(formData.maxWinners.trim()),
        paymentProvider: formData.paymentProvider,
        phoneNumber: formData.phoneNumber.replace(/[\s-]/g, ""),
      });

      triggerHaptic('success');
      showToast({
        message: 'Reward question created successfully!',
        type: 'success',
      });
      resetAndClose();
    } catch (error) {
      triggerHaptic('error');
      showToast({
        message: error instanceof Error ? error.message : 'Failed to create question',
        type: 'error',
      });
    } finally {
      submitDebounceRef.current = false;
    }
  };

  return (
    <Modal
      visible={visible}
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle="pageSheet"
      onRequestClose={handleClose}
      statusBarTranslucent
      navigationBarTranslucent
      accessibilityViewIsModal
    >
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <KeyboardAvoidingView
          style={styles.keyboardAvoidingView}
          behavior="padding"
          keyboardVerticalOffset={0}
        >
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <Text style={[styles.title, { color: colors.text }]}>Upload Instant Reward Question</Text>
            <Pressable
              style={[styles.closeButton, { backgroundColor: colors.secondary, opacity: createQuestion.isPending ? 0.5 : 1 }]}
              onPress={() => { triggerHaptic('light'); handleClose(); }}
              disabled={createQuestion.isPending}
              accessibilityRole="button"
              accessibilityLabel="Close modal"
              accessibilityHint="Closes the upload reward question form"
              accessibilityState={{ disabled: createQuestion.isPending }}
              hitSlop={8}
            >
              <X size={ICON_SIZE.lg} color={colors.text} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scrollView}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* Question Text */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Question</Text>
              <FormInput
                placeholder="Enter your question"
                value={formData.text}
                onChangeText={(text) => updateFormField('text', text)}
                multiline
                numberOfLines={3}
                error={errors.text}
                touched={Boolean(errors.text)}
              />
            </View>

            {/* Options */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Answer Options (at least 2 required)</Text>
              <FormInput
                placeholder="Option A"
                value={formData.option1}
                onChangeText={(text) => updateFormField('option1', text, 'options')}
                error={errors.options}
                touched={Boolean(errors.options)}
              />
              <FormInput
                placeholder="Option B"
                value={formData.option2}
                onChangeText={(text) => updateFormField('option2', text, 'options')}
                error={errors.options}
                touched={Boolean(errors.options)}
              />
              <FormInput
                placeholder="Option C (optional)"
                value={formData.option3}
                onChangeText={(text) => updateFormField('option3', text, 'options')}
              />
              <FormInput
                placeholder="Option D (optional)"
                value={formData.option4}
                onChangeText={(text) => updateFormField('option4', text, 'options')}
              />
            </View>

            {/* Correct Answer */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Correct Answer</Text>
              <FormInput
                placeholder="Enter matching option text or key (A–D)"
                value={formData.correctAnswer}
                onChangeText={(text) => updateFormField('correctAnswer', text)}
                error={errors.correctAnswer}
                touched={Boolean(errors.correctAnswer)}
              />
            </View>

            {/* Reward Settings */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Reward Settings</Text>
              <View style={styles.row}>
                <View style={styles.halfInput}>
                  <FormInput
                    placeholder="Reward Amount (UGX)"
                    value={formData.rewardAmount}
                    onChangeText={(text) => updateFormField('rewardAmount', text)}
                    keyboardType="number-pad"
                    error={errors.rewardAmount}
                    touched={Boolean(errors.rewardAmount)}
                  />
                </View>
                <View style={styles.halfInput}>
                  <FormInput
                    placeholder="Max Winners (1-10)"
                    value={formData.maxWinners}
                    onChangeText={(text) => updateFormField('maxWinners', text)}
                    keyboardType="number-pad"
                    error={errors.maxWinners}
                    touched={Boolean(errors.maxWinners)}
                  />
                </View>
              </View>
              <FormInput
                placeholder="Expiry Hours (1-168)"
                value={formData.expiryHours}
                onChangeText={(text) => updateFormField('expiryHours', text)}
                keyboardType="number-pad"
                error={errors.expiryHours}
                touched={Boolean(errors.expiryHours)}
              />
            </View>

            {/* Payment Settings */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Payment Settings</Text>
              <View
                style={styles.providerRow}
                accessibilityRole="radiogroup"
                accessibilityLabel="Payment provider"
              >
                {(["MTN", "AIRTEL"] as const).map((provider) => {
                  const selected = formData.paymentProvider === provider;
                  return (
                    <Pressable
                      key={provider}
                      onPress={() => {
                        triggerHaptic("selection");
                        updateFormField('paymentProvider', provider);
                      }}
                      style={[
                        styles.providerOption,
                        {
                          borderColor: selected ? colors.primary : colors.border,
                          backgroundColor: selected ? withAlpha(colors.primary, 0.1) : colors.card,
                        },
                      ]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`${provider} payment provider`}
                    >
                      <Text
                        style={[
                          styles.providerText,
                          { color: selected ? colors.primary : colors.text },
                        ]}
                      >
                        {provider === "MTN" ? "MTN" : "Airtel"}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <FormInput
                placeholder="Phone Number (e.g. 0770000000)"
                value={formData.phoneNumber}
                onChangeText={(text) => updateFormField('phoneNumber', text)}
                keyboardType="phone-pad"
                error={errors.phoneNumber}
                touched={Boolean(errors.phoneNumber)}
              />
            </View>

            {/* Submit Button */}
            <PrimaryButton
              title="Create Question"
              onPress={handleSubmit}
              loading={createQuestion.isPending}
              disabled={createQuestion.isPending}
              accessibilityState={{ disabled: createQuestion.isPending, busy: createQuestion.isPending }}
              style={styles.submitButton}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  keyboardAvoidingView: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.base,
    borderBottomWidth: BORDER_WIDTH.thin,
  },
  title: {
    fontSize: TYPOGRAPHY.fontSize.xl,
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    flex: 1,
  },
  closeButton: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: SPACING.lg,
    paddingBottom: SPACING['3xl'],
  },
  section: {
    marginBottom: SPACING.xl,
  },
  sectionTitle: {
    fontSize: TYPOGRAPHY.fontSize.lg,
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    marginBottom: SPACING.md,
  },
  row: {
    flexDirection: "row",
    gap: SPACING.md,
  },
  halfInput: {
    flex: 1,
  },
  providerRow: {
    flexDirection: "row",
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  providerOption: {
    flex: 1,
    minHeight: COMPONENT_SIZE.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.thin,
  },
  providerText: {
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontFamily: TYPOGRAPHY.fontFamily.medium,
  },
  submitButton: {
    marginTop: SPACING.sm,
  },
});