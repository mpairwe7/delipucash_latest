import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Star, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from '@/utils/haptics';
import { useReducedMotion } from '@/utils/accessibility';
import { useAuthStore } from '@/utils/auth/store';
import {
  COMPONENT_SIZE,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
  withAlpha,
} from '@/utils/theme';
import { FONT_SCALE, useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { useToast } from '@/components/ui/Toast';
import {
  buildSupportMailtoUrl,
  type FAQCategory,
  type FeedbackSubmission,
  type SupportTicket,
} from '@/services/supportApi';
import {
  useSubmitFeedback,
  useSubmitSupportTicket,
} from '@/services/supportHooks';

export interface SupportSubmissionModalProps {
  visible: boolean;
  mode: 'feedback' | 'bug';
  onClose: () => void;
}

const FEEDBACK_CATEGORIES: { id: FeedbackSubmission['category']; label: string }[] = [
  { id: 'app', label: 'App' },
  { id: 'support', label: 'Support' },
  { id: 'feature', label: 'Feature' },
  { id: 'bug', label: 'Bug' },
];

const TICKET_CATEGORIES: { id: FAQCategory; label: string }[] = [
  { id: 'technical', label: 'Technical' },
  { id: 'payments', label: 'Payments' },
  { id: 'rewards', label: 'Rewards' },
  { id: 'surveys', label: 'Surveys' },
  { id: 'account', label: 'Account' },
  { id: 'general', label: 'General' },
];

const TICKET_PRIORITIES: { id: SupportTicket['priority']; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'urgent', label: 'Urgent' },
];

export function SupportSubmissionModal({
  visible,
  mode,
  onClose,
}: SupportSubmissionModalProps): React.ReactElement {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const { isTablet, modalMaxWidth } = useResponsiveLayout();
  const { showToast } = useToast();
  const userId = useAuthStore((s) => s.auth?.user?.id ?? 'anonymous');

  const { mutateAsync: submitFeedbackMutate, isPending: isSubmittingFeedback } =
    useSubmitFeedback();
  const { mutateAsync: submitTicketMutate, isPending: isSubmittingTicket } =
    useSubmitSupportTicket();

  const [rating, setRating] = useState(5);
  const [feedbackCategory, setFeedbackCategory] =
    useState<FeedbackSubmission['category']>('app');
  const [comment, setComment] = useState('');

  const [subject, setSubject] = useState('');
  const [ticketCategory, setTicketCategory] = useState<FAQCategory>('technical');
  const [priority, setPriority] = useState<SupportTicket['priority']>('medium');
  const [description, setDescription] = useState('');

  const [validationError, setValidationError] = useState<string | null>(null);

  const isPending = isSubmittingFeedback || isSubmittingTicket;
  const isFeedback = mode === 'feedback';
  const submittingRef = useRef(false);
  const openSessionRef = useRef(0);

  const reportValidationError = useCallback((message: string) => {
    setValidationError(message);
    AccessibilityInfo.announceForAccessibility(message);
  }, []);

  const handleClose = useCallback(() => {
    if (isPending || submittingRef.current) return;
    onClose();
  }, [isPending, onClose]);

  useEffect(() => {
    openSessionRef.current += 1;
    submittingRef.current = false;
    if (!visible) {
      setRating(5);
      setFeedbackCategory('app');
      setComment('');
      setSubject('');
      setTicketCategory('technical');
      setPriority('medium');
      setDescription('');
      setValidationError(null);
    }
  }, [visible]);

  useEffect(() => {
    setValidationError(null);
  }, [mode]);

  const openEmailFallback = useCallback(
    (mailSubject: string, mailBody: string) => {
      Linking.openURL(buildSupportMailtoUrl(mailSubject, mailBody)).catch(() => {
        showToast({ message: 'Unable to open email app', type: 'error' });
      });
    },
    [showToast],
  );

  const handleSubmit = useCallback(async () => {
    if (submittingRef.current || isPending) return;
    setValidationError(null);

    if (isFeedback) {
      const trimmedComment = comment.trim();
      if (!trimmedComment) {
        reportValidationError('Please enter your feedback before submitting.');
        return;
      }

      submittingRef.current = true;
      const sessionId = openSessionRef.current;
      try {
        const result = await submitFeedbackMutate({
          rating,
          category: feedbackCategory,
          comment: trimmedComment,
          userId,
        });
        if (sessionId !== openSessionRef.current) return;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        if (result.success && result.synced) {
          showToast({ message: result.message, type: 'success' });
        } else {
          const mailSubject = `DelipuCash Feedback (${feedbackCategory}, ${rating}/5)`;
          const mailBody = `Rating: ${rating}/5\nCategory: ${feedbackCategory}\nReference: ${result.ticketId ?? 'local'}\n\n${trimmedComment}`;
          showToast({
            message: result.message,
            type: 'info',
            duration: 7000,
            action: 'Email',
            onAction: () => openEmailFallback(mailSubject, mailBody),
          });
        }
        onClose();
      } catch (err) {
        if (sessionId !== openSessionRef.current) return;
        reportValidationError(
          err instanceof Error ? err.message : 'Could not save feedback. Please try again.',
        );
      } finally {
        submittingRef.current = false;
      }
      return;
    }

    const trimmedSubject = subject.trim();
    const trimmedDescription = description.trim();
    if (!trimmedSubject) {
      reportValidationError('Please enter a short summary of the issue.');
      return;
    }
    if (!trimmedDescription) {
      reportValidationError('Please describe the bug and steps to reproduce.');
      return;
    }

    submittingRef.current = true;
    const sessionId = openSessionRef.current;
    try {
      const ticket = await submitTicketMutate({
        userId,
        subject: trimmedSubject,
        description: trimmedDescription,
        category: ticketCategory,
        priority,
      });
      if (sessionId !== openSessionRef.current) return;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (ticket.synced) {
        showToast({ message: 'Bug report submitted. Thank you!', type: 'success' });
      } else {
        const mailSubject = `DelipuCash Bug Report [${priority.toUpperCase()}]: ${trimmedSubject}`;
        const mailBody = `Category: ${ticketCategory}\nPriority: ${priority}\nReference: ${ticket.id}\n\n${trimmedDescription}`;
        showToast({
          message: 'Saved on device. Tap Email to send directly to support.',
          type: 'info',
          duration: 7000,
          action: 'Email',
          onAction: () => openEmailFallback(mailSubject, mailBody),
        });
      }
      onClose();
    } catch (err) {
      if (sessionId !== openSessionRef.current) return;
      reportValidationError(
        err instanceof Error ? err.message : 'Could not save bug report. Please try again.',
      );
    } finally {
      submittingRef.current = false;
    }
  }, [
    isPending,
    isFeedback,
    comment,
    rating,
    feedbackCategory,
    userId,
    subject,
    description,
    ticketCategory,
    priority,
    submitFeedbackMutate,
    submitTicketMutate,
    showToast,
    openEmailFallback,
    reportValidationError,
    onClose,
  ]);

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType={reduceMotion ? 'none' : 'slide'}
      onRequestClose={handleClose}
      accessibilityViewIsModal
    >
      <View style={[styles.backdrop, { backgroundColor: colors.backdrop }]}>
        <Pressable
          testID="support-modal-backdrop"
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
          disabled={isPending}
          accessible={false}
          importantForAccessibility="no"
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          pointerEvents="box-none"
          style={styles.keyboardView}
        >
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom, SPACING.lg),
              },
              isTablet && { maxWidth: modalMaxWidth, alignSelf: 'center', width: '100%' },
            ]}
          >
            <View style={[styles.header, { borderBottomColor: colors.border }]}>
              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.heading}
                accessibilityRole="header"
                style={[styles.title, { color: colors.text }]}
              >
                {isFeedback ? 'Send Feedback' : 'Report a Bug'}
              </Text>
              <Pressable
                onPress={handleClose}
                disabled={isPending}
                style={styles.closeButton}
                accessibilityRole="button"
                accessibilityLabel="Close form"
                accessibilityState={{ disabled: isPending }}
                hitSlop={8}
              >
                <X size={22} color={colors.text} strokeWidth={1.75} />
              </Pressable>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.scrollContent}
            >
              {isFeedback ? (
                <>
                  <Text
                    allowFontScaling
                    maxFontSizeMultiplier={FONT_SCALE.label}
                    style={[styles.label, { color: colors.textSecondary }]}
                  >
                    Rating
                  </Text>
                  <View
                    style={styles.starRow}
                    accessibilityRole="radiogroup"
                    accessibilityLabel="Rate your experience"
                  >
                    {[1, 2, 3, 4, 5].map((value) => {
                      const selected = value <= rating;
                      return (
                        <Pressable
                          key={value}
                          onPress={() => setRating(value)}
                          style={[
                            styles.starButton,
                            {
                              backgroundColor:
                                value === rating
                                  ? withAlpha(colors.warning, 0.16)
                                  : colors.background,
                              borderColor:
                                value === rating ? colors.warning : colors.border,
                            },
                          ]}
                          accessibilityRole="radio"
                          accessibilityLabel={`${value} out of 5 stars`}
                          accessibilityState={{ checked: value === rating }}
                        >
                          <Star
                            size={22}
                            color={selected ? colors.warning : colors.textMuted}
                            fill={selected ? colors.warning : 'transparent'}
                            strokeWidth={1.75}
                          />
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text
                    allowFontScaling
                    maxFontSizeMultiplier={FONT_SCALE.label}
                    style={[styles.label, { color: colors.textSecondary }]}
                  >
                    Category
                  </Text>
                  <View
                    style={styles.chipRow}
                    accessibilityRole="radiogroup"
                    accessibilityLabel="Feedback category"
                  >
                    {FEEDBACK_CATEGORIES.map((item) => {
                      const active = feedbackCategory === item.id;
                      return (
                        <Pressable
                          key={item.id}
                          onPress={() => setFeedbackCategory(item.id)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active
                                ? colors.primary
                                : colors.background,
                              borderColor: active ? colors.primary : colors.border,
                            },
                          ]}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: active }}
                        >
                          <Text
                            allowFontScaling
                            maxFontSizeMultiplier={FONT_SCALE.label}
                            style={[
                              styles.chipText,
                              { color: active ? colors.primaryText : colors.text },
                            ]}
                          >
                            {item.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text
                    allowFontScaling
                    maxFontSizeMultiplier={FONT_SCALE.label}
                    style={[styles.label, { color: colors.textSecondary }]}
                  >
                    Comments
                  </Text>
                  <TextInput
                    style={[
                      styles.textArea,
                      {
                        backgroundColor: colors.background,
                        borderColor: colors.border,
                        color: colors.text,
                      },
                    ]}
                    placeholder="Share what works well or what we should improve..."
                    placeholderTextColor={colors.textMuted}
                    value={comment}
                    onChangeText={(text) => {
                      setComment(text);
                      if (validationError) setValidationError(null);
                    }}
                    multiline
                    textAlignVertical="top"
                    maxLength={1000}
                    accessibilityLabel="Feedback comments"
                  />
                </>
              ) : (
                <>
                  <Text
                    allowFontScaling
                    maxFontSizeMultiplier={FONT_SCALE.label}
                    style={[styles.label, { color: colors.textSecondary }]}
                  >
                    Summary
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.background,
                        borderColor: colors.border,
                        color: colors.text,
                      },
                    ]}
                    placeholder="Short title for the issue"
                    placeholderTextColor={colors.textMuted}
                    value={subject}
                    onChangeText={(text) => {
                      setSubject(text);
                      if (validationError) setValidationError(null);
                    }}
                    maxLength={120}
                    accessibilityLabel="Bug summary"
                  />

                  <Text
                    allowFontScaling
                    maxFontSizeMultiplier={FONT_SCALE.label}
                    style={[styles.label, { color: colors.textSecondary }]}
                  >
                    Category
                  </Text>
                  <View
                    style={styles.chipRow}
                    accessibilityRole="radiogroup"
                    accessibilityLabel="Bug category"
                  >
                    {TICKET_CATEGORIES.map((item) => {
                      const active = ticketCategory === item.id;
                      return (
                        <Pressable
                          key={item.id}
                          onPress={() => setTicketCategory(item.id)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active
                                ? colors.primary
                                : colors.background,
                              borderColor: active ? colors.primary : colors.border,
                            },
                          ]}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: active }}
                        >
                          <Text
                            allowFontScaling
                            maxFontSizeMultiplier={FONT_SCALE.label}
                            style={[
                              styles.chipText,
                              { color: active ? colors.primaryText : colors.text },
                            ]}
                          >
                            {item.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text
                    allowFontScaling
                    maxFontSizeMultiplier={FONT_SCALE.label}
                    style={[styles.label, { color: colors.textSecondary }]}
                  >
                    Priority
                  </Text>
                  <View
                    style={styles.chipRow}
                    accessibilityRole="radiogroup"
                    accessibilityLabel="Bug priority"
                  >
                    {TICKET_PRIORITIES.map((item) => {
                      const active = priority === item.id;
                      return (
                        <Pressable
                          key={item.id}
                          onPress={() => setPriority(item.id)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active
                                ? colors.primary
                                : colors.background,
                              borderColor: active ? colors.primary : colors.border,
                            },
                          ]}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: active }}
                        >
                          <Text
                            allowFontScaling
                            maxFontSizeMultiplier={FONT_SCALE.label}
                            style={[
                              styles.chipText,
                              { color: active ? colors.primaryText : colors.text },
                            ]}
                          >
                            {item.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text
                    allowFontScaling
                    maxFontSizeMultiplier={FONT_SCALE.label}
                    style={[styles.label, { color: colors.textSecondary }]}
                  >
                    Description
                  </Text>
                  <TextInput
                    style={[
                      styles.textArea,
                      {
                        backgroundColor: colors.background,
                        borderColor: colors.border,
                        color: colors.text,
                      },
                    ]}
                    placeholder="What happened, and what did you expect?"
                    placeholderTextColor={colors.textMuted}
                    value={description}
                    onChangeText={(text) => {
                      setDescription(text);
                      if (validationError) setValidationError(null);
                    }}
                    multiline
                    textAlignVertical="top"
                    maxLength={1500}
                    accessibilityLabel="Bug description"
                  />
                </>
              )}

              {validationError && (
                <Text
                  allowFontScaling
                  maxFontSizeMultiplier={FONT_SCALE.body}
                  accessibilityRole="alert"
                  accessibilityLiveRegion="assertive"
                  style={[styles.errorText, { color: colors.error }]}
                >
                  {validationError}
                </Text>
              )}

              <Pressable
                onPress={handleSubmit}
                disabled={isPending}
                style={[
                  styles.submitButton,
                  {
                    backgroundColor: isPending
                      ? withAlpha(colors.primary, 0.6)
                      : colors.primary,
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel={isFeedback ? 'Submit feedback' : 'Submit bug report'}
                accessibilityState={{ disabled: isPending, busy: isPending }}
              >
                {isPending ? (
                  <ActivityIndicator color={colors.primaryText} />
                ) : (
                  <Text
                    allowFontScaling
                    maxFontSizeMultiplier={FONT_SCALE.body}
                    style={[styles.submitText, { color: colors.primaryText }]}
                  >
                    {isFeedback ? 'Submit Feedback' : 'Submit Bug Report'}
                  </Text>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  keyboardView: {
    width: '100%',
    maxHeight: '90%',
  },
  sheet: {
    borderTopLeftRadius: RADIUS['2xl'],
    borderTopRightRadius: RADIUS['2xl'],
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
  },
  title: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
  },
  closeButton: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: COMPONENT_SIZE.touchTarget / 2,
  },
  scrollContent: {
    padding: SPACING.lg,
    gap: SPACING.sm,
  },
  label: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginTop: SPACING.xs,
  },
  starRow: {
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  starButton: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  chip: {
    minHeight: COMPONENT_SIZE.touchTarget,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  chipText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  input: {
    minHeight: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  textArea: {
    minHeight: 112,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginTop: SPACING.xs,
  },
  submitButton: {
    minHeight: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING.md,
  },
  submitText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
});

export default SupportSubmissionModal;
