/**
 * Payment Method Sheet
 *
 * Multi-step bottom sheet for selecting a payment method and completing
 * a subscription purchase via Google Play or Mobile Money.
 *
 * Steps:
 * 1. SELECT_METHOD — choose Google Play, MTN MoMo, or Airtel Money
 * 2. ENTER_PHONE — phone number input (MoMo only)
 * 3. CONFIRM — receipt card with plan + amount + phone
 * 4. PROCESSING — STK push polling with real-time status
 *
 * @module components/payment/PaymentMethodSheet
 */

import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  AccessibilityInfo,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from '@/utils/haptics';
import {
  X,
  ShoppingBag,
  Smartphone,
  Shield,
  ChevronLeft,
} from 'lucide-react-native';
import type { PurchasesPackage } from 'react-native-purchases';
import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  BORDER_WIDTH,
  SHADOWS,
  withAlpha,
} from '@/utils/theme';
import { PhoneInput } from '@/components/PhoneInput';
import { PrimaryButton } from '@/components/PrimaryButton';
import { PaymentMethodCard, type PaymentMethodType } from './PaymentMethodCard';
import { MoMoProcessingStatus } from './MoMoProcessingStatus';
import { useMoMoPaymentFlow, useMoMoPlans, type FeatureType } from '@/services/subscriptionPaymentHooks';
import { isDirectMoMoEnabled } from '@/utils/billingConfig';
import { useReducedMotion } from '@/utils/accessibility';
import { FONT_SCALE, useResponsiveLayout } from '@/hooks/useResponsiveLayout';

// ============================================================================
// TYPES
// ============================================================================

interface PaymentMethodSheetProps {
  visible: boolean;
  onClose: () => void;
  selectedPackage: PurchasesPackage | null;
  selectedPlanType: string;
  planPrice: number;
  planCurrency: string;
  featureType?: FeatureType;
  onGooglePlayPurchase: () => void;
  onMoMoPurchaseComplete: () => void;
}

type Step = 'SELECT_METHOD' | 'ENTER_PHONE' | 'CONFIRM' | 'PROCESSING';

// Uganda phone number validation patterns (MSISDN format: 256 prefix)
const UG_MTN_REGEX = /^256(77|78|76|39)\d{7}$/;
const UG_AIRTEL_REGEX = /^256(70|75)\d{7}$/;
const UG_LOCAL_9_DIGIT = /^7\d{8}$/;

const PACKAGE_TO_PLAN: Record<string, string> = {
  DAILY: 'DAILY',
  WEEKLY: 'WEEKLY',
  MONTHLY: 'MONTHLY',
  TWO_MONTH: 'MONTHLY',
  THREE_MONTH: 'QUARTERLY',
  SIX_MONTH: 'HALF_YEARLY',
  ANNUAL: 'YEARLY',
  LIFETIME: 'LIFETIME',
};

const STEPS: readonly Step[] = ['SELECT_METHOD', 'ENTER_PHONE', 'CONFIRM', 'PROCESSING'];
const STEP_LABELS: readonly string[] = [
  'Select payment method',
  'Enter phone number',
  'Confirm payment',
  'Processing',
];

const maskPhone = (phone: string): string =>
  phone.length > 6 ? `${phone.slice(0, 4)}****${phone.slice(-3)}` : phone;

export const PaymentMethodSheet: React.FC<PaymentMethodSheetProps> = ({
  visible,
  onClose,
  selectedPackage,
  selectedPlanType,
  planPrice,
  planCurrency,
  featureType = 'SURVEY',
  onGooglePlayPurchase,
  onMoMoPurchaseComplete,
}) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const { isTablet, sheetMaxWidth } = useResponsiveLayout();
  const momoFlow = useMoMoPaymentFlow(featureType);
  const { reset: resetMoMoFlow } = momoFlow;
  const { data: momoPlans } = useMoMoPlans(featureType);
  const momoEnabled = isDirectMoMoEnabled();

  const [step, setStep] = useState<Step>('SELECT_METHOD');
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethodType>('GOOGLE_PLAY');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);

  const momoPlanType = useMemo(() => {
    return PACKAGE_TO_PLAN[selectedPlanType] ?? selectedPlanType;
  }, [selectedPlanType]);

  const momoPlan = useMemo(() => {
    return momoPlans?.find((p) => p.type === momoPlanType);
  }, [momoPlans, momoPlanType]);

  const displayPrice = momoPlan?.price ?? planPrice;
  const displayCurrency = momoPlan?.currency ?? planCurrency;

  useEffect(() => {
    if (visible) {
      setStep('SELECT_METHOD');
      setSelectedMethod('GOOGLE_PLAY');
      setPhoneNumber('');
      setPhoneError(null);
    }
    resetMoMoFlow();
  }, [visible, resetMoMoFlow]);

  // Watch MoMo flow status for completion — brief dwell so user sees success
  useEffect(() => {
    if (momoFlow.status === 'SUCCESSFUL') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      AccessibilityInfo.announceForAccessibility('Payment successful!');
      const timer = setTimeout(() => {
        onMoMoPurchaseComplete();
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [momoFlow.status, onMoMoPurchaseComplete]);

  // ── Handlers ──

  const handleMethodSelect = useCallback((method: PaymentMethodType) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setSelectedMethod(method);
  }, []);

  const handleContinueFromMethod = useCallback(() => {
    if (selectedMethod === 'GOOGLE_PLAY') {
      onClose();
      onGooglePlayPurchase();
    } else {
      setStep('ENTER_PHONE');
    }
  }, [selectedMethod, onClose, onGooglePlayPurchase]);

  const normalizePhoneNumber = useCallback((value: string) => value.replace(/\D/g, ''), []);
  const toUgMsisdn = useCallback((digits: string) => {
    if (digits.startsWith('256')) return digits;
    if (digits.startsWith('0')) return `256${digits.slice(1)}`;
    if (UG_LOCAL_9_DIGIT.test(digits)) return `256${digits}`;
    return digits;
  }, []);

  const handleContinueFromPhone = useCallback(() => {
    const cleanPhone = normalizePhoneNumber(phoneNumber);
    if (cleanPhone.length < 10 || cleanPhone.length > 13) {
      setPhoneError('Enter a valid phone number (e.g., 0700123456 or 256700123456)');
      return;
    }
    const ugMsisdn = toUgMsisdn(cleanPhone);
    if (selectedMethod === 'MTN_MOMO') {
      if (!UG_MTN_REGEX.test(ugMsisdn)) {
        setPhoneError('Use a valid MTN Uganda number (077... 078... or 076...)');
        return;
      }
    } else if (selectedMethod === 'AIRTEL_MONEY') {
      if (!UG_AIRTEL_REGEX.test(ugMsisdn)) {
        setPhoneError('Use a valid Airtel Uganda number (070... or 075...)');
        return;
      }
    }
    setPhoneError(null);
    setStep('CONFIRM');
  }, [phoneNumber, normalizePhoneNumber, selectedMethod, toUgMsisdn]);

  const handleConfirmPayment = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const provider = selectedMethod === 'MTN_MOMO' ? 'MTN' : 'AIRTEL';
    const cleanPhone = normalizePhoneNumber(phoneNumber);
    const msisdn = toUgMsisdn(cleanPhone);
    momoFlow.initiate({
      phoneNumber: msisdn,
      provider,
      planType: momoPlanType,
    });
  }, [selectedMethod, phoneNumber, normalizePhoneNumber, toUgMsisdn, momoPlanType, momoFlow]);

  useEffect(() => {
    if (momoFlow.paymentId && step === 'CONFIRM') {
      setStep('PROCESSING');
    }
  }, [momoFlow.paymentId, step]);

  const handleRetry = useCallback(() => {
    momoFlow.reset();
    setStep('CONFIRM');
  }, [momoFlow]);

  const handleGooglePlayFallback = useCallback(() => {
    momoFlow.reset();
    onClose();
    onGooglePlayPurchase();
  }, [momoFlow, onClose, onGooglePlayPurchase]);

  const handleBack = useCallback(() => {
    if (step === 'ENTER_PHONE') setStep('SELECT_METHOD');
    else if (step === 'CONFIRM') setStep('ENTER_PHONE');
  }, [step]);

  const providerName = selectedMethod === 'MTN_MOMO' ? 'MTN Mobile Money' : 'Airtel Money';

  const stepIndex = STEPS.indexOf(step);

  useEffect(() => {
    if (visible && stepIndex >= 0) {
      AccessibilityInfo.announceForAccessibility(`Step ${stepIndex + 1} of ${STEPS.length}: ${STEP_LABELS[stepIndex]}`);
    }
  }, [stepIndex, visible]);

  const totalSteps = STEPS.length;

  return (
    <Modal
      visible={visible}
      animationType={reduceMotion ? 'none' : 'slide'}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={step === 'PROCESSING' ? undefined : onClose}
    >
      <Pressable
        style={[styles.overlay, { backgroundColor: colors.backdrop }]}
        onPress={step === 'PROCESSING' ? undefined : onClose}
        disabled={step === 'PROCESSING'}
        accessibilityLabel={step === 'PROCESSING' ? 'Processing payment, please wait' : 'Close payment sheet'}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.keyboardAvoid}
        >
          <Pressable
            style={[
              styles.sheet,
              isTablet && { maxWidth: sheetMaxWidth, alignSelf: 'center', width: '100%' },
              {
                backgroundColor: colors.background,
                paddingBottom: insets.bottom + SPACING.base,
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <View style={styles.header}>
              {(step === 'ENTER_PHONE' || step === 'CONFIRM') && (
                <Pressable
                  onPress={handleBack}
                  hitSlop={12}
                  style={styles.backButton}
                  accessibilityRole="button"
                  accessibilityLabel="Go back"
                >
                  <ChevronLeft size={24} color={colors.text} />
                </Pressable>
              )}

              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.heading}
                accessibilityRole="header"
                style={[styles.headerTitle, { color: colors.text }]}
              >
                {step === 'SELECT_METHOD' && 'Payment Method'}
                {step === 'ENTER_PHONE' && 'Enter Phone Number'}
                {step === 'CONFIRM' && 'Confirm Payment'}
                {step === 'PROCESSING' && 'Processing'}
              </Text>

              {step !== 'PROCESSING' && (
                <Pressable
                  onPress={onClose}
                  hitSlop={12}
                  style={styles.closeButton}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                >
                  <X size={22} color={colors.textMuted} />
                </Pressable>
              )}
            </View>

            {/* Step indicator */}
            <View
              style={styles.stepIndicator}
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel={`Step ${stepIndex + 1} of ${totalSteps}: ${STEP_LABELS[stepIndex]}`}
              accessibilityValue={{ min: 0, max: totalSteps, now: stepIndex + 1 }}
            >
              {Array.from({ length: totalSteps }).map((_, i) => (
                <View
                  key={i}
                  style={[
                    styles.stepDot,
                    {
                      backgroundColor:
                        i <= stepIndex ? colors.primary : withAlpha(colors.text, 0.15),
                      width: i === stepIndex ? 20 : 8,
                    },
                  ]}
                />
              ))}
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.scrollContent}
            >
              {/* ── STEP 1: SELECT METHOD ── */}
              {step === 'SELECT_METHOD' && (
                <View style={styles.stepContent}>
                  <View style={styles.methodCards}>
                    <PaymentMethodCard
                      method="GOOGLE_PLAY"
                      name="Google Play"
                      description="Credit card, debit card, or Google Play balance"
                      icon={<ShoppingBag size={22} color={colors.primary} />}
                      isSelected={selectedMethod === 'GOOGLE_PLAY'}
                      onSelect={handleMethodSelect}
                      badge="recommended"
                      brandColor={colors.primary}
                    />

                    {momoEnabled && (
                      <>
                        <PaymentMethodCard
                          method="MTN_MOMO"
                          name="MTN Mobile Money"
                          description="Pay directly from your MTN MoMo wallet"
                          icon={<Smartphone size={22} color="#FFCC00" />}
                          isSelected={selectedMethod === 'MTN_MOMO'}
                          onSelect={handleMethodSelect}
                          brandColor="#FFCC00"
                        />

                        <PaymentMethodCard
                          method="AIRTEL_MONEY"
                          name="Airtel Money"
                          description="Pay directly from your Airtel Money wallet"
                          icon={<Smartphone size={22} color="#FF0000" />}
                          isSelected={selectedMethod === 'AIRTEL_MONEY'}
                          onSelect={handleMethodSelect}
                          brandColor="#FF0000"
                        />
                      </>
                    )}
                    {!momoEnabled && (
                      <Text
                        allowFontScaling
                        maxFontSizeMultiplier={FONT_SCALE.label}
                        style={[styles.securityText, { color: colors.textMuted, textAlign: 'center' }]}
                      >
                        Pay securely with credit/debit card or eligible Google Play payment methods.
                      </Text>
                    )}
                  </View>

                  <PrimaryButton
                    title={selectedMethod === 'GOOGLE_PLAY' ? 'Continue with Google Play' : 'Continue'}
                    onPress={handleContinueFromMethod}
                    variant="primary"
                    size="large"
                  />

                  {/* Security note */}
                  <View style={styles.securityNote}>
                    <Shield size={14} color={colors.success} />
                    <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.securityText, { color: colors.textMuted }]}>
                      All payments are secure and encrypted
                    </Text>
                  </View>
                </View>
              )}

              {/* ── STEP 2: ENTER PHONE ── */}
              {step === 'ENTER_PHONE' && (
                <View style={styles.stepContent}>
                  <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.stepDescription, { color: colors.textSecondary }]}>
                    Enter the {providerName} number to receive the payment prompt.
                  </Text>

                  <PhoneInput
                    label="Phone Number"
                    value={phoneNumber}
                    onChangeText={setPhoneNumber}
                    error={phoneError}
                    touched={Boolean(phoneError)}
                    placeholder="0700 123 456"
                    defaultCountryCode="+256"
                  />

                  <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.securityText, { color: colors.textMuted, textAlign: 'center', marginTop: SPACING.xs }]}>
                    Use your registered {providerName} number (e.g., 0700 123 456)
                  </Text>

                  <PrimaryButton
                    title="Continue"
                    onPress={handleContinueFromPhone}
                    variant="primary"
                    size="large"
                    style={{ marginTop: SPACING.lg }}
                  />
                </View>
              )}

              {/* ── STEP 3: CONFIRM ── */}
              {step === 'CONFIRM' && (
                <View style={styles.stepContent}>
                  {/* Receipt card */}
                  <View style={[styles.receiptCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <View style={styles.receiptRow}>
                      <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.receiptLabel, { color: colors.textSecondary }]}>Plan</Text>
                      <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.receiptValue, { color: colors.text }]}>
                        {momoPlan?.name ?? momoPlanType}
                      </Text>
                    </View>
                    <View style={[styles.receiptDivider, { backgroundColor: colors.border }]} />
                    <View style={styles.receiptRow}>
                      <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.receiptLabel, { color: colors.textSecondary }]}>Amount</Text>
                      <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.receiptValue, styles.tabularValue, { color: colors.text }]}>
                        {displayPrice.toLocaleString()} {displayCurrency}
                      </Text>
                    </View>
                    <View style={[styles.receiptDivider, { backgroundColor: colors.border }]} />
                    <View style={styles.receiptRow}>
                      <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.receiptLabel, { color: colors.textSecondary }]}>Provider</Text>
                      <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.receiptValue, { color: colors.text }]}>{providerName}</Text>
                    </View>
                    <View style={[styles.receiptDivider, { backgroundColor: colors.border }]} />
                    <View style={styles.receiptRow}>
                      <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.receiptLabel, { color: colors.textSecondary }]}>Phone</Text>
                      <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.receiptValue, styles.tabularValue, { color: colors.text }]}>{maskPhone(phoneNumber)}</Text>
                    </View>
                  </View>

                  <PrimaryButton
                    title={`Confirm & Pay ${displayPrice.toLocaleString()} ${displayCurrency}`}
                    onPress={handleConfirmPayment}
                    loading={momoFlow.isInitiating}
                    disabled={momoFlow.isInitiating}
                    variant="primary"
                    size="large"
                    style={{ marginTop: SPACING.lg }}
                  />

                  <View style={styles.securityNote}>
                    <Shield size={14} color={colors.success} />
                    <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.securityText, { color: colors.textMuted }]}>
                      You will receive a prompt on your phone to confirm
                    </Text>
                  </View>
                </View>
              )}

              {/* ── STEP 4: PROCESSING ── */}
              {step === 'PROCESSING' && (
                <MoMoProcessingStatus
                  provider={selectedMethod === 'MTN_MOMO' ? 'MTN' : 'AIRTEL'}
                  phoneNumber={phoneNumber}
                  status={momoFlow.status}
                  startedAt={momoFlow.startedAt}
                  error={momoFlow.initiationError ?? momoFlow.networkError}
                  onCancel={() => {
                    momoFlow.reset();
                    setStep('SELECT_METHOD');
                  }}
                  onRetry={handleRetry}
                  onGooglePlayFallback={handleGooglePlayFallback}
                  onContinue={() => {
                    onMoMoPurchaseComplete();
                  }}
                />
              )}
            </ScrollView>
          </Pressable>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
};

// ============================================================================
// STYLES
// ============================================================================

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  keyboardAvoid: {
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: RADIUS['2xl'],
    borderTopRightRadius: RADIUS['2xl'],
    maxHeight: '85%',
    ...SHADOWS.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.sm,
    minHeight: 48,
  },
  headerTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
    textAlign: 'center',
    flex: 1,
  },
  backButton: {
    position: 'absolute',
    left: SPACING.lg,
    zIndex: 1,
    padding: SPACING.xs,
  },
  closeButton: {
    position: 'absolute',
    right: SPACING.lg,
    zIndex: 1,
    padding: SPACING.xs,
  },
  stepIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingVertical: SPACING.sm,
  },
  stepDot: {
    height: 4,
    borderRadius: 2,
  },
  scrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.lg,
  },
  stepContent: {
    paddingTop: SPACING.base,
  },
  methodCards: {
    gap: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  stepDescription: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    textAlign: 'center',
    marginBottom: SPACING.lg,
    lineHeight: TYPOGRAPHY.fontSize.sm * 1.5,
  },
  receiptCard: {
    borderRadius: RADIUS.lg,
    borderWidth: BORDER_WIDTH.thin,
    padding: SPACING.base,
    ...SHADOWS.sm,
  },
  receiptRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
  },
  receiptLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  receiptValue: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  tabularValue: {
    fontVariant: ['tabular-nums'],
  },
  receiptDivider: {
    height: 1,
  },
  securityNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    marginTop: SPACING.base,
  },
  securityText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
});

export default PaymentMethodSheet;
