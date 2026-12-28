/**
 * Inline Premium Section Component
 *
 * A reusable expand/collapse premium purchase section that embeds directly
 * within tab screens (Surveys, Videos). Supports both Google Play and MoMo.
 *
 * Three states:
 * 1. Collapsed banner — shows active/inactive status, tap to expand
 * 2. Expanded — PaymentTabSwitcher + plan cards + purchase flow
 * 3. Processing — MoMo STK push polling (reuses MoMoProcessingStatus)
 *
 * @module components/payment/InlinePremiumSection
 */

import React, {
  useState,
  useCallback,
  useMemo,
  forwardRef,
  useImperativeHandle,
  useRef,
  useEffect,
} from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Alert,
  AccessibilityInfo,
  findNodeHandle,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
} from 'react-native-reanimated';
import * as Haptics from '@/utils/haptics';
import { useReducedMotion } from '@/utils/accessibility';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';
import { PurchasesPackage, PURCHASES_ERROR_CODE } from 'react-native-purchases';
import {
  Crown,
  ChevronDown,
  ChevronUp,
  CheckCircle,
  Shield,
  AlertTriangle,
  AlertCircle,
  Smartphone,
} from 'lucide-react-native';

import {
  COMPONENT_SIZE,
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  BORDER_WIDTH,
  withAlpha,
} from '@/utils/theme';
import { PrimaryButton } from '@/components/PrimaryButton';
import { PhoneInput } from '@/components/PhoneInput';
import { SubscriptionPackageCard } from './SubscriptionPackageCard';
import { MoMoPlanCard } from './MoMoPlanCard';
import { MoMoProcessingStatus } from './MoMoProcessingStatus';
import { PaymentTabSwitcher, type PaymentTab } from './PaymentTabSwitcher';
import { PaymentMethodCard } from './PaymentMethodCard';

import {
  useOfferings,
  usePurchase,
  useRestorePurchases,
  useSurveyPremium,
  useVideoPremium,
  useBillingIssueDetection,
} from '@/services/purchasesHooks';
import { purchasesService } from '@/services/purchasesService';
import { isDirectMoMoEnabled, openManageSubscriptions } from '@/utils/billingConfig';
import {
  useMoMoPlans,
  useMoMoPaymentFlow,
  type FeatureType,
} from '@/services/subscriptionPaymentHooks';
import {
  usePaymentFlowStore,
  selectLastUsedPhone,
  selectLastUsedProvider,
  selectSurveyPreferredTab,
  selectVideoPreferredTab,
} from '@/store/PaymentFlowStore';

// ============================================================================
// TYPES
// ============================================================================

export interface FeatureItem {
  icon: React.ComponentType<{ size: number; color: string; strokeWidth?: number }>;
  text: string;
}

export interface InlinePremiumSectionProps {
  featureType: FeatureType;
  features: FeatureItem[];
  title: string;
  accentColor?: string;
  hideRestoreButton?: boolean;
  onPurchaseComplete?: () => void;
}

export interface InlinePremiumSectionRef {
  expand: () => void;
  collapse: () => void;
}

type MoMoStep = 'select_plan' | 'enter_phone' | 'confirm' | 'processing';

const maskPhone = (phone: string): string =>
  phone.length > 6 ? `${phone.slice(0, 4)}****${phone.slice(-3)}` : phone;

// ============================================================================
// CONSTANTS
// ============================================================================

const UG_MTN_REGEX = /^256(77|78|76|39)\d{7}$/;
const UG_AIRTEL_REGEX = /^256(70|75)\d{7}$/;
const UG_LOCAL_9_DIGIT = /^7\d{8}$/;

// ============================================================================
// COMPONENT
// ============================================================================

export const InlinePremiumSection = forwardRef<InlinePremiumSectionRef, InlinePremiumSectionProps>(({
  featureType,
  features,
  title,
  accentColor,
  hideRestoreButton = false,
  onPurchaseComplete,
}, ref) => {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const accent = accentColor ?? colors.primary;

  const storedTab = usePaymentFlowStore(
    featureType === 'SURVEY' ? selectSurveyPreferredTab : selectVideoPreferredTab
  );
  const setFeaturePreferredTab = usePaymentFlowStore((s) => s.setFeaturePreferredTab);
  const momoEnabled = isDirectMoMoEnabled();

  const [isExpanded, setIsExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<PaymentTab>(
    momoEnabled ? (storedTab ?? 'google_play') : 'google_play',
  );
  const effectiveTab: PaymentTab = momoEnabled ? activeTab : 'google_play';
  const [selectedPackage, setSelectedPackage] = useState<PurchasesPackage | null>(null);
  const [isPurchasing, setIsPurchasing] = useState(false);

  // MoMo state
  const [momoStep, setMoMoStep] = useState<MoMoStep>('select_plan');
  const [selectedMomoPlan, setSelectedMomoPlan] = useState<string | null>(null);
  const [selectedProvider, setSelectedProvider] = useState<'MTN' | 'AIRTEL' | null>(null);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);

  const surveyPremium = useSurveyPremium();
  const videoPremium = useVideoPremium();
  const premium = featureType === 'SURVEY' ? surveyPremium : videoPremium;
  const {
    data: offerings,
    isLoading: offeringsLoading,
    isError: offeringsError,
    refetch: refetchOfferings,
  } = useOfferings();
  const { mutate: purchase } = usePurchase();
  const { mutate: restore, isPending: isRestoring } = useRestorePurchases();
  const { data: momoPlans, isLoading: momoPlansLoading } = useMoMoPlans(featureType);
  const momoFlow = useMoMoPaymentFlow(featureType);
  const { billingIssue } = useBillingIssueDetection();

  const lastUsedPhone = usePaymentFlowStore(selectLastUsedPhone);
  const lastUsedProvider = usePaymentFlowStore(selectLastUsedProvider);
  const setLastUsedDetails = usePaymentFlowStore((s) => s.setLastUsedDetails);

  useEffect(() => {
    if (lastUsedPhone) setPhoneNumber((prev) => prev || lastUsedPhone);
    if (lastUsedProvider) setSelectedProvider((prev) => prev ?? lastUsedProvider);
  }, [lastUsedPhone, lastUsedProvider]);

  const expandedRef = useRef<View>(null);
  const expandFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (expandFocusTimerRef.current) {
        clearTimeout(expandFocusTimerRef.current);
        expandFocusTimerRef.current = null;
      }
    };
  }, []);

  const resetMoMoState = useCallback(() => {
    setMoMoStep('select_plan');
    setSelectedMomoPlan(null);
    setSelectedProvider(null);
    setPhoneError(null);
    momoFlow.reset();
  }, [momoFlow]);

  const handleProviderSelect = useCallback((provider: 'MTN' | 'AIRTEL') => {
    if (provider !== selectedProvider) {
      setPhoneNumber('');
      setPhoneError(null);
      if (momoStep === 'enter_phone' || momoStep === 'confirm') {
        setMoMoStep('select_plan');
      }
    }
    setSelectedProvider(provider);
  }, [selectedProvider, momoStep]);

  useImperativeHandle(ref, () => ({
    expand: () => {
      setIsExpanded(true);
      if (expandFocusTimerRef.current) clearTimeout(expandFocusTimerRef.current);
      expandFocusTimerRef.current = setTimeout(() => {
        expandFocusTimerRef.current = null;
        const node = findNodeHandle(expandedRef.current);
        if (node) AccessibilityInfo.setAccessibilityFocus(node);
      }, 300);
    },
    collapse: () => {
      if (expandFocusTimerRef.current) {
        clearTimeout(expandFocusTimerRef.current);
        expandFocusTimerRef.current = null;
      }
      setIsExpanded(false);
      resetMoMoState();
    },
  }), [resetMoMoState]);

  // ── Derived state ──
  const featureOffering = useMemo(() => {
    if (!offerings) return null;
    const offeringKey = featureType === 'SURVEY' ? 'survey_premium' : 'video_premium';
    return offerings.all?.[offeringKey] ?? offerings.current;
  }, [offerings, featureType]);

  const packages = useMemo(() => {
    return featureOffering?.availablePackages ?? [];
  }, [featureOffering]);

  // ── Handlers ──
  const toggleExpand = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setIsExpanded((prev) => {
      if (prev) resetMoMoState();
      return !prev;
    });
  }, [resetMoMoState]);

  // Google Play purchase
  const handleGooglePlayPurchase = useCallback(() => {
    if (!selectedPackage || isPurchasing) return;
    setIsPurchasing(true);

    purchase(selectedPackage, {
      onSuccess: (result) => {
        setIsPurchasing(false);
        if (result.success) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          AccessibilityInfo.announceForAccessibility('Purchase successful!');
          setIsExpanded(false);
          onPurchaseComplete?.();
        } else if (!result.userCancelled) {
          const errorCode = (result as any).errorCode;
          if (errorCode === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) {
            Alert.alert('Payment Pending', 'Your payment is being processed. You\'ll get access once it completes.');
          } else {
            Alert.alert('Purchase Failed', result.error || 'Something went wrong. Please try again.');
          }
        }
      },
      onError: () => {
        setIsPurchasing(false);
        Alert.alert('Error', 'Something went wrong. Please try again.');
      },
    });
  }, [selectedPackage, isPurchasing, purchase, onPurchaseComplete]);

  const normalizePhoneNumber = useCallback((value: string) => value.replace(/\D/g, ''), []);
  const toUgMsisdn = useCallback((digits: string) => {
    if (digits.startsWith('256')) return digits;
    if (digits.startsWith('0')) return `256${digits.slice(1)}`;
    if (UG_LOCAL_9_DIGIT.test(digits)) return `256${digits}`;
    return digits;
  }, []);

  // MoMo phone validation + initiate
  const handleMoMoConfirm = useCallback(() => {
    const cleanPhone = normalizePhoneNumber(phoneNumber);
    if (cleanPhone.length < 10 || cleanPhone.length > 13) {
      setPhoneError('Enter a valid phone number (10-13 digits)');
      return;
    }
    const ugMsisdn = toUgMsisdn(cleanPhone);
    if (selectedProvider === 'MTN') {
      if (!UG_MTN_REGEX.test(ugMsisdn)) {
        setPhoneError('Use a valid MTN Uganda number (077... 078... or 076...)');
        return;
      }
    } else if (selectedProvider === 'AIRTEL') {
      if (!UG_AIRTEL_REGEX.test(ugMsisdn)) {
        setPhoneError('Use a valid Airtel Uganda number (070... or 075...)');
        return;
      }
    }
    setPhoneError(null);
    setMoMoStep('confirm');
  }, [phoneNumber, normalizePhoneNumber, selectedProvider, toUgMsisdn]);

  const handleMoMoInitiate = useCallback(() => {
    if (!selectedMomoPlan || !selectedProvider) return;
    const cleanPhone = normalizePhoneNumber(phoneNumber);
    const msisdn = toUgMsisdn(cleanPhone);

    setLastUsedDetails(cleanPhone, selectedProvider);

    momoFlow.initiate({
      phoneNumber: msisdn,
      provider: selectedProvider,
      planType: selectedMomoPlan,
    });
  }, [selectedMomoPlan, selectedProvider, phoneNumber, normalizePhoneNumber, toUgMsisdn, momoFlow, setLastUsedDetails]);

  useEffect(() => {
    if (momoFlow.paymentId && momoStep === 'confirm') {
      setMoMoStep('processing');
    }
  }, [momoFlow.paymentId, momoStep]);

  // MoMo flow success
  useEffect(() => {
    if (momoFlow.status === 'SUCCESSFUL') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      AccessibilityInfo.announceForAccessibility('Payment successful!');
      const timer = setTimeout(() => {
        setIsExpanded(false);
        resetMoMoState();
        onPurchaseComplete?.();
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [momoFlow.status, resetMoMoState, onPurchaseComplete]);

  const selectedPlanData = useMemo(() => {
    return momoPlans?.find((p) => p.type === selectedMomoPlan);
  }, [momoPlans, selectedMomoPlan]);

  // ── Render ──
  return (
    <View style={styles.wrapper}>
      {/* Collapsed Banner */}
      <Pressable
        onPress={toggleExpand}
        accessibilityRole="button"
        accessibilityState={{ expanded: isExpanded }}
        accessibilityLabel={
          premium.isPremium
            ? premium.source === 'ADMIN'
              ? `${title} active, included with admin role.`
              : `${title} active, ${premium.remainingDays} days remaining. Tap to view details.`
            : `${title} inactive. Tap to subscribe.`
        }
        style={[
          styles.banner,
          {
            backgroundColor: premium.isPremium
              ? withAlpha(colors.success, 0.08)
              : withAlpha(accent, 0.08),
            borderColor: premium.isPremium
              ? withAlpha(colors.success, 0.3)
              : withAlpha(accent, 0.3),
          },
        ]}
      >
        <View style={[styles.bannerIcon, { backgroundColor: withAlpha(accent, 0.15) }]}>
          {premium.isPremium ? (
            <CheckCircle size={20} color={colors.success} />
          ) : (
            <Crown size={20} color={accent} />
          )}
        </View>

        <View style={styles.bannerContent}>
          <Text style={[styles.bannerTitle, { color: premium.isPremium ? colors.success : accent }]}>
            {premium.isPremium ? `${title} Active` : title}
          </Text>
          <Text style={[styles.bannerSubtitle, { color: colors.textMuted }]}>
            {premium.isPremium
              ? premium.source === 'ADMIN'
                ? 'Included with your admin role'
                : `${premium.remainingDays} days remaining${premium.source === 'GOOGLE_PLAY' ? ' \u2022 Auto-renewing' : ''}`
              : 'Tap to unlock premium features'}
          </Text>
        </View>

        {!premium.isPremium && (
          <View style={[styles.subscribePill, { backgroundColor: accent }]}>
            <Text
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.button}
              style={[styles.subscribePillText, { color: colors.primaryText }]}
            >
              Subscribe
            </Text>
          </View>
        )}

        {isExpanded ? (
          <ChevronUp size={18} color={colors.textMuted} />
        ) : (
          <ChevronDown size={18} color={colors.textMuted} />
        )}
      </Pressable>

      {/* Billing Issue Warning */}
      {billingIssue && (
        <View style={[styles.billingWarning, { backgroundColor: withAlpha(colors.warning, 0.1), borderColor: withAlpha(colors.warning, 0.3) }]}>
          <AlertTriangle size={16} color={colors.warning} />
          <Text style={[styles.billingWarningText, { color: colors.warning }]}>
            {billingIssue.message}
          </Text>
          {billingIssue.source === 'GOOGLE_PLAY' && (
            <Pressable
              onPress={() => {
                openManageSubscriptions().catch(() => {});
              }}
              accessibilityRole="button"
              accessibilityLabel="Fix payment method in Google Play"
              style={styles.billingActionBtn}
            >
              <Text style={[styles.billingActionText, { color: colors.warning }]}>
                Fix Payment Method
              </Text>
            </Pressable>
          )}
        </View>
      )}

      {/* Expanded Content */}
      {isExpanded && (
        <Animated.View
          ref={expandedRef}
          style={styles.expandedContainer}
          entering={reduceMotion ? undefined : FadeIn.duration(250)}
          exiting={reduceMotion ? undefined : FadeOut.duration(150)}
          accessibilityLabel={`${title} purchase options`}
        >
          {/* Feature list */}
          <View style={styles.featureList}>
            {features.map((feature, idx) => (
              <View key={idx} style={styles.featureRow}>
                <feature.icon size={16} color={accent} strokeWidth={2} />
                <Text style={[styles.featureText, { color: colors.text }]}>{feature.text}</Text>
              </View>
            ))}
          </View>

          {momoEnabled && (
            <PaymentTabSwitcher
              activeTab={effectiveTab}
              onTabChange={(tab) => {
                setActiveTab(tab);
                setFeaturePreferredTab(featureType === 'SURVEY' ? 'SURVEY' : 'VIDEO', tab);
              }}
            />
          )}

          {effectiveTab === 'google_play' && (
            <Animated.View
              entering={reduceMotion ? undefined : FadeIn.duration(200)}
              style={styles.tabPanel}
            >
              {offeringsError ? (
                <View style={styles.offeringsState}>
                  <Text style={[styles.emptyText, { color: colors.error }]}>
                    Could not load Google Play plans. Check your connection and try again.
                  </Text>
                  <Pressable
                    onPress={() => {
                      refetchOfferings().catch(() => {});
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Retry loading Google Play plans"
                    style={styles.retryBtn}
                  >
                    <Text style={[styles.restoreText, { color: colors.primaryAccent }]}>
                      Retry
                    </Text>
                  </Pressable>
                </View>
              ) : packages.length === 0 && !offeringsLoading ? (
                <View style={styles.offeringsState}>
                  <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                    {!purchasesService.isConfigured()
                      ? 'Google Play Billing is not configured for this build yet.'
                      : momoEnabled
                        ? 'No Google Play plans available yet. Try Mobile Money instead.'
                        : 'No Google Play plans available yet. Please check back shortly.'}
                  </Text>
                  <Pressable
                    onPress={() => {
                      refetchOfferings().catch(() => {});
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Retry loading Google Play plans"
                    style={styles.retryBtn}
                  >
                    <Text style={[styles.restoreText, { color: colors.primaryAccent }]}>
                      Retry
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <View accessibilityRole="radiogroup" accessibilityLabel="Google Play subscription plans">
                  {packages.map((pkg) => (
                    <SubscriptionPackageCard
                      key={pkg.identifier}
                      package={pkg}
                      isSelected={selectedPackage?.identifier === pkg.identifier}
                      onSelect={() => setSelectedPackage(pkg)}
                      badge={
                        pkg.packageType === 'MONTHLY' ? 'popular' :
                        pkg.packageType === 'ANNUAL' ? 'best-value' :
                        pkg.packageType === 'SIX_MONTH' ? 'recommended' :
                        undefined
                      }
                    />
                  ))}
                </View>
              )}

              <Text style={[styles.carrierNote, { color: colors.textMuted }]}>
                Pay securely with card or eligible Google Play payment methods.
              </Text>

              {packages.length > 0 && (
                <PrimaryButton
                  title={isPurchasing ? 'Processing...' : 'Subscribe via Google Play'}
                  onPress={handleGooglePlayPurchase}
                  loading={isPurchasing}
                  disabled={!selectedPackage || isPurchasing}
                  style={{ marginTop: SPACING.md }}
                />
              )}

              {premium.isPremium && premium.source === 'GOOGLE_PLAY' && (
                <Pressable
                  onPress={() => {
                    openManageSubscriptions().catch(() => {});
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Manage subscription in Google Play"
                  style={styles.restoreBtn}
                >
                  <Text
                    allowFontScaling
                    maxFontSizeMultiplier={FONT_SCALE.button}
                    style={[styles.restoreText, { color: colors.primaryAccent }]}
                  >
                    Manage in Google Play
                  </Text>
                </Pressable>
              )}

              {!hideRestoreButton && (
                <Pressable
                  onPress={() => restore()}
                  disabled={isRestoring}
                  accessibilityRole="button"
                  accessibilityLabel="Restore previous purchases"
                  style={styles.restoreBtn}
                >
                  <Text
                    allowFontScaling
                    maxFontSizeMultiplier={FONT_SCALE.button}
                    style={[styles.restoreText, { color: colors.primaryAccent }]}
                  >
                    {isRestoring ? 'Restoring...' : 'Restore Purchases'}
                  </Text>
                </Pressable>
              )}
            </Animated.View>
          )}

          {momoEnabled && effectiveTab === 'mobile_money' && (
            <Animated.View
              entering={reduceMotion ? undefined : FadeIn.duration(200)}
              style={styles.tabPanel}
            >
              {momoStep === 'select_plan' && (
                <>
                  {/* Plan Selection */}
                  <View accessibilityRole="radiogroup" accessibilityLabel="Mobile Money plans">
                    {momoPlans?.map((plan) => (
                      <MoMoPlanCard
                        key={plan.id}
                        plan={plan}
                        isSelected={selectedMomoPlan === plan.type}
                        onSelect={setSelectedMomoPlan}
                      />
                    ))}
                  </View>

                  {momoPlansLoading && (
                    <Text style={[styles.emptyText, { color: colors.textMuted }]}>Loading plans...</Text>
                  )}

                  {/* Provider Selection */}
                  {selectedMomoPlan && (
                    <Animated.View
                      entering={reduceMotion ? undefined : FadeIn.duration(200)}
                      style={styles.providerSection}
                    >
                      <Text style={[styles.sectionLabel, { color: colors.text }]}>
                        Select Provider
                      </Text>
                      <View style={styles.providerRow}>
                        <PaymentMethodCard
                          method="MTN_MOMO"
                          name="MTN Mobile Money"
                          description="Pay with your MTN MoMo wallet"
                          icon={
                            <View style={{ alignItems: 'center', justifyContent: 'center' }}>
                              <Smartphone size={16} color="#FFCC00" />
                              <Text style={{ fontWeight: '800', fontSize: 10, color: '#FFCC00', marginTop: 1, letterSpacing: 0.5 }}>MTN</Text>
                            </View>
                          }
                          isSelected={selectedProvider === 'MTN'}
                          onSelect={() => handleProviderSelect('MTN')}
                          brandColor="#FFCC00"
                          style={{ flex: 1 }}
                        />
                        <PaymentMethodCard
                          method="AIRTEL_MONEY"
                          name="Airtel Money"
                          description="Pay with your Airtel Money wallet"
                          icon={
                            <View style={{ alignItems: 'center', justifyContent: 'center' }}>
                              <Smartphone size={16} color="#FF0000" />
                              <Text style={{ fontWeight: '800', fontSize: 9, color: '#FF0000', marginTop: 1, letterSpacing: 0.5 }}>AIRTEL</Text>
                            </View>
                          }
                          isSelected={selectedProvider === 'AIRTEL'}
                          onSelect={() => handleProviderSelect('AIRTEL')}
                          brandColor="#FF0000"
                          style={{ flex: 1 }}
                        />
                      </View>
                    </Animated.View>
                  )}

                  {selectedMomoPlan && selectedProvider && (
                    <PrimaryButton
                      title="Continue"
                      onPress={() => setMoMoStep('enter_phone')}
                      style={{ marginTop: SPACING.md }}
                    />
                  )}
                </>
              )}

              {momoStep === 'enter_phone' && (
                <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
                  <Text style={[styles.sectionLabel, { color: colors.text }]}>
                    Enter your {selectedProvider} number
                  </Text>
                  <PhoneInput
                    value={phoneNumber}
                    onChangeText={(text) => {
                      setPhoneNumber(text);
                      if (phoneError) setPhoneError(null);
                    }}
                    error={phoneError ?? undefined}
                    placeholder="e.g. 0700 123 456"
                  />
                  <View style={styles.momoButtonRow}>
                    <Pressable
                      onPress={() => setMoMoStep('select_plan')}
                      accessibilityRole="button"
                      style={styles.backBtn}
                    >
                      <Text
                        allowFontScaling
                        maxFontSizeMultiplier={FONT_SCALE.button}
                        style={[styles.backBtnText, { color: colors.primaryAccent }]}
                      >
                        Back
                      </Text>
                    </Pressable>
                    <View style={{ flex: 1 }}>
                      <PrimaryButton
                        title="Continue"
                        onPress={handleMoMoConfirm}
                      />
                    </View>
                  </View>
                </KeyboardAvoidingView>
              )}

              {momoStep === 'confirm' && selectedPlanData && (
                <>
                  {momoFlow.initiationError && (
                    <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(200)} style={[styles.errorBanner, { backgroundColor: withAlpha(colors.error, 0.1), borderColor: withAlpha(colors.error, 0.3) }]}>
                      <AlertCircle size={16} color={colors.error} />
                      <Text
                        allowFontScaling
                        maxFontSizeMultiplier={FONT_SCALE.body}
                        style={[styles.errorBannerText, { color: colors.error }]}
                      >
                        {momoFlow.initiationError?.message ?? String(momoFlow.initiationError)}
                      </Text>
                    </Animated.View>
                  )}

                  <View style={[styles.receipt, { backgroundColor: withAlpha(colors.card, 0.8), borderColor: withAlpha(colors.border, 0.3) }]}>
                    <Text
                      allowFontScaling
                      maxFontSizeMultiplier={FONT_SCALE.label}
                      style={[styles.receiptTitle, { color: colors.text }]}
                    >
                      Payment Summary
                    </Text>
                    <ReceiptRow label="Plan" value={selectedPlanData.name} colors={colors} />
                    <ReceiptRow label="Amount" value={`UGX ${selectedPlanData.price.toLocaleString()}`} colors={colors} />
                    <ReceiptRow label="Provider" value={selectedProvider ?? ''} colors={colors} />
                    <ReceiptRow label="Phone" value={maskPhone(phoneNumber)} colors={colors} />
                    <ReceiptRow label="Duration" value={`${selectedPlanData.durationDays} days`} colors={colors} />
                  </View>

                  <View style={styles.momoButtonRow}>
                    <Pressable
                      onPress={() => setMoMoStep('enter_phone')}
                      accessibilityRole="button"
                      style={styles.backBtn}
                    >
                      <Text
                        allowFontScaling
                        maxFontSizeMultiplier={FONT_SCALE.button}
                        style={[styles.backBtnText, { color: colors.primaryAccent }]}
                      >
                        Back
                      </Text>
                    </Pressable>
                    <View style={{ flex: 1 }}>
                      <PrimaryButton
                        title={`Pay UGX ${selectedPlanData.price.toLocaleString()}`}
                        onPress={handleMoMoInitiate}
                        loading={momoFlow.isInitiating}
                        disabled={momoFlow.isInitiating}
                      />
                    </View>
                  </View>

                  <View style={styles.securityNote}>
                    <Shield size={14} color={colors.textMuted} />
                    <Text style={[styles.securityText, { color: colors.textMuted }]}>
                      Secured by {selectedProvider} Mobile Money
                    </Text>
                  </View>
                </>
              )}

              {momoStep === 'processing' && (
                <MoMoProcessingStatus
                  status={momoFlow.status}
                  provider={selectedProvider ?? 'MTN'}
                  phoneNumber={phoneNumber}
                  startedAt={momoFlow.startedAt}
                  error={momoFlow.initiationError ?? momoFlow.networkError}
                  onRetry={() => {
                    momoFlow.reset();
                    setMoMoStep('confirm');
                  }}
                  onCancel={() => {
                    momoFlow.reset();
                    setMoMoStep('select_plan');
                  }}
                  onGooglePlayFallback={() => {
                    momoFlow.reset();
                    setMoMoStep('select_plan');
                    setActiveTab('google_play');
                  }}
                />
              )}
            </Animated.View>
          )}
        </Animated.View>
      )}
    </View>
  );
});

InlinePremiumSection.displayName = 'InlinePremiumSection';

// ============================================================================
// SUB-COMPONENTS
// ============================================================================

const ReceiptRow = React.memo(({ label, value, colors }: { label: string; value: string; colors: any }) => (
  <View style={styles.receiptRow}>
    <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.receiptLabel, { color: colors.textMuted }]}>{label}</Text>
    <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.receiptValue, { color: colors.text }]}>{value}</Text>
  </View>
));

ReceiptRow.displayName = 'ReceiptRow';

// ============================================================================
// STYLES
// ============================================================================

const styles = StyleSheet.create({
  wrapper: {
    marginHorizontal: SPACING.md,
    marginBottom: SPACING.md,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  bannerIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerContent: {
    flex: 1,
  },
  bannerTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  bannerSubtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    marginTop: 1,
  },
  subscribePill: {
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.full,
  },
  subscribePillText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
  billingWarning: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.md,
    padding: SPACING.sm,
    marginTop: SPACING.xs,
  },
  billingWarningText: {
    flex: 1,
    minWidth: 160,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
  billingActionBtn: {
    minHeight: COMPONENT_SIZE.touchTarget,
    justifyContent: 'center',
    paddingHorizontal: SPACING.xs,
  },
  billingActionText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
    textDecorationLine: 'underline',
  },
  offeringsState: {
    alignItems: 'center',
  },
  retryBtn: {
    minHeight: COMPONENT_SIZE.touchTarget,
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
  },
  carrierNote: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    textAlign: 'center',
    marginTop: SPACING.xs,
  },
  expandedContainer: {
    marginTop: SPACING.sm,
    overflow: 'hidden',
  },
  featureList: {
    marginBottom: SPACING.md,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginBottom: SPACING.xs + 2,
  },
  featureText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    flex: 1,
  },
  tabPanel: {
    marginTop: SPACING.md,
  },
  emptyText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    textAlign: 'center',
    paddingVertical: SPACING.lg,
  },
  restoreBtn: {
    alignSelf: 'center',
    minHeight: COMPONENT_SIZE.touchTarget,
    justifyContent: 'center',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    marginTop: SPACING.xs,
  },
  restoreText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  providerSection: {
    marginTop: SPACING.md,
  },
  sectionLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginBottom: SPACING.sm,
  },
  providerRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  momoButtonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.md,
  },
  backBtn: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    minHeight: 48,
    justifyContent: 'center',
  },
  backBtnText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  receipt: {
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    marginTop: SPACING.sm,
  },
  receiptTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
    marginBottom: SPACING.sm,
  },
  receiptRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.xs,
  },
  receiptLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  receiptValue: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontVariant: ['tabular-nums'],
  },
  securityNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    marginTop: SPACING.md,
    paddingBottom: SPACING.sm,
  },
  securityText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.md,
    padding: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
});
