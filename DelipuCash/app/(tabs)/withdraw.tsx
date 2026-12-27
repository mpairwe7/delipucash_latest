import React, { useState, useCallback, memo } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  AccessibilityInfo,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  CreditCard,
  ChevronRight,
  Phone,
  AlertCircle,
  CheckCircle,
  Clock,
  Copy,
  ArrowUpRight,
} from "lucide-react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import Animated, {
  cancelAnimation,
  FadeIn,
  FadeInDown,
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withSequence,
  withTiming,
  Easing,
  withDelay,
  ReduceMotion,
} from "react-native-reanimated";
import { useReducedMotion } from "@/utils/accessibility";
import { StatusBar } from "expo-status-bar";
import { useStatusBar } from "@/hooks/useStatusBar";
import {
  useTheme,
  ThemeColors,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  ICON_SIZE,
  COMPONENT_SIZE,
  BORDER_WIDTH,
} from "@/utils/theme";
import { router, Href } from "expo-router";
import {
  paymentMethods,
  formatCurrency,
} from "@/services/api";
import { queryKeys } from "@/services/hooks";
import { useRedeem, extractErrorMessage } from "@/services/redemptionHooks";
import { useQueryClient } from "@tanstack/react-query";
import { useUnreadNotificationCount } from "@/services/notificationHooks";
import { useRewardConfig, pointsToUgx } from "@/services/configHooks";
import { cashToPoints, useInstantRewardStore } from "@/store/InstantRewardStore";
import useUser from "@/utils/useUser";
import { useFormValidation, validators } from "@/utils/validation";
import { NotificationBell } from "@/components";

interface PaymentMethod {
  id: string;
  name: string;
  minWithdrawal: number;
  maxWithdrawal: number;
  processingTime: string;
}

interface FormValues {
  amount: string;
  phoneNumber: string;
}

interface FormState {
  values: FormValues;
  errors: Record<string, string | null>;
  touched: Record<string, boolean>;
  handleChange: (name: string, value: string) => void;
  handleBlur: (name: string) => void;
}

interface PaymentMethodCardProps {
  method: PaymentMethod;
  colors: ThemeColors;
  onPress: () => void;
}

const PaymentMethodCard = memo<PaymentMethodCardProps>(
  ({ method, colors, onPress }) => (
    <TouchableOpacity
      style={[styles.methodCard, { backgroundColor: colors.card }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Select ${method.name}`}
    >
      <View style={[styles.methodIcon, { backgroundColor: colors.secondary }]}>
        <CreditCard size={24} color={colors.text} strokeWidth={1.5} />
      </View>

      <View style={styles.methodInfo}>
        <Text style={[styles.methodName, { color: colors.text }]}>
          {method.name}
        </Text>
        <Text style={[styles.methodDetails, { color: colors.textMuted }]}>
          {formatCurrency(method.minWithdrawal)} -{" "}
          {formatCurrency(method.maxWithdrawal)} • {method.processingTime}
        </Text>
      </View>

      <ChevronRight size={20} color={colors.textMuted} strokeWidth={1.5} />
    </TouchableOpacity>
  )
);

PaymentMethodCard.displayName = "PaymentMethodCard";

// ── Animated success ring ───────────────────────────────────────────────────
const SuccessPulseRing = memo<{ color: string }>(({ color }) => {
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const opacity = useSharedValue(0.5);

  React.useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(scale);
      cancelAnimation(opacity);
      scale.value = 1;
      opacity.value = 0.25;
      return;
    }
    scale.value = withRepeat(
      withSequence(
        withTiming(1.6, { duration: 1200, easing: Easing.out(Easing.ease) }),
        withTiming(1, { duration: 800, easing: Easing.in(Easing.ease) }),
      ),
      3,
      false,
    );
    opacity.value = withRepeat(
      withSequence(
        withTiming(0, { duration: 1200, easing: Easing.out(Easing.ease) }),
        withTiming(0.5, { duration: 800, easing: Easing.in(Easing.ease) }),
      ),
      3,
      false,
    );
    return () => {
      cancelAnimation(scale);
      cancelAnimation(opacity);
    };
  }, [scale, opacity, reduceMotion]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      style={[
        styles.pulseRing,
        { borderColor: color },
        animatedStyle,
      ]}
    />
  );
});
SuccessPulseRing.displayName = "SuccessPulseRing";

/**
 * Withdraw screen component
 * Handles the multi-step withdrawal process
 */
export default function WithdrawScreen(): React.ReactElement {
  const insets = useSafeAreaInsets();
  const { colors, style: statusBarStyle } = useStatusBar(); // Focus-aware status bar management
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod | null>(null);
  const [transactionRef, setTransactionRef] = useState<string | null>(null);
  // Server-confirmed withdrawal amount (may differ from requested due to rounding)
  const [confirmedCashValue, setConfirmedCashValue] = useState<number | null>(null);
  // Server-confirmed points deducted
  const [confirmedPointsDeducted, setConfirmedPointsDeducted] = useState<number | null>(null);
  
  const { data: user, refetch: refetchUser } = useUser();
  const { data: unreadCount } = useUnreadNotificationCount();
  const redeemMutation = useRedeem();
  const queryClient = useQueryClient();
  const syncWalletFromServer = useInstantRewardStore((s) => s.syncWalletFromServer);
  
  const { data: rewardConfig } = useRewardConfig();
  const walletBalance = user?.walletBalance || 0;
  const userPoints = user?.points ?? 0;
  const pointsCashValue = rewardConfig ? pointsToUgx(userPoints, rewardConfig) : 0;
  const phoneNumber = user?.phone || user?.telephone || "";

  // Validation schema updates reactively when selectedMethod changes (step 2+)
  const minAmount = selectedMethod?.minWithdrawal ?? 0;
  const maxAmount = selectedMethod
    ? Math.min(selectedMethod.maxWithdrawal, walletBalance)
    : walletBalance;

  const validationSchema = {
    amount: [
      validators.required,
      validators.numeric,
      validators.min(minAmount || 1),
      validators.max(maxAmount || 1),
    ],
    phoneNumber: [validators.required, validators.phoneNumber],
  };

  const form = useFormValidation(
    { amount: "", phoneNumber },
    validationSchema
  ) as FormState;

  const handleMethodSelect = (method: PaymentMethod): void => {
    setSelectedMethod(method);
    setStep(2);
  };

  const handleSubmit = (): void => {
    const isValid = Object.keys(validationSchema).every((key) => {
      const value = form.values[key as keyof FormValues];
      const rules = validationSchema[key as keyof typeof validationSchema];
      return !rules.some((rule) => rule(value, key));
    });

    if (!isValid) {
      Alert.alert("Validation Error", "Please check your inputs");
      return;
    }

    setStep(3);
  };

  const handleConfirm = async (): Promise<void> => {
    if (!selectedMethod) return;

    const amount = parseFloat(form.values.amount);
    const pointsNeeded = cashToPoints(amount, rewardConfig ?? undefined);

    redeemMutation.mutate(
      {
        pointsToRedeem: pointsNeeded,
        cashValue: amount,
        provider: selectedMethod.id.toUpperCase() as 'MTN' | 'AIRTEL',
        phoneNumber: form.values.phoneNumber,
        type: 'CASH',
      },
      {
        onSuccess: (data) => {
          redeemMutation.resetIdempotencyKey();
          setTransactionRef(data?.transactionRef ?? null);
          setConfirmedCashValue(data?.cashValue ?? amount);
          setConfirmedPointsDeducted(data?.pointsDeducted ?? pointsNeeded);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          AccessibilityInfo.announceForAccessibility(
            `Withdrawal of ${formatCurrency(data?.cashValue ?? amount)} initiated successfully. ${data?.pointsDeducted ?? pointsNeeded} points deducted.`
          );
          setStep(4);
        },
        onError: (err) => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          Alert.alert("Error", extractErrorMessage(err));
        },
      }
    );
  };

  const handleDone = useCallback(async (): Promise<void> => {
    try {
      // Force-refetch user profile to get ground-truth balance before navigating
      const result = await queryClient.fetchQuery({
        queryKey: queryKeys.user,
        staleTime: 0, // Force fresh fetch
      }) as any;

      // Sync Zustand store from server's authoritative balance
      if (result?.points != null && rewardConfig) {
        syncWalletFromServer(pointsToUgx(result.points, rewardConfig));
      }
    } catch {
      // If refetch fails, still navigate — the background invalidation will catch up
    }
    router.canGoBack() ? router.back() : router.replace('/(tabs)/profile-new');
  }, [queryClient, rewardConfig, syncWalletFromServer]);

  const renderStepIndicator = (): React.ReactElement => (
    <View
      style={styles.stepIndicator}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${step} of 4`}
      accessibilityValue={{ min: 1, max: 4, now: step }}
    >
      {[1, 2, 3, 4].map((s) => (
        <View
          key={s}
          style={[
            styles.stepBar,
            {
              backgroundColor: s <= step ? colors.primary : colors.secondary,
            },
          ]}
        />
      ))}
    </View>
  );

  const renderStep1 = (): React.ReactElement => (
    <View style={styles.stepContent}>
      <Text style={[styles.stepTitle, { color: colors.text }]}>
        Select Payment Method
      </Text>

      <View style={styles.methodsList}>
        {(paymentMethods as PaymentMethod[]).map((method) => (
          <PaymentMethodCard
            key={method.id}
            method={method}
            colors={colors}
            onPress={() => handleMethodSelect(method)}
          />
        ))}
      </View>
    </View>
  );

  const renderStep2 = (): React.ReactElement | null => {
    if (!selectedMethod) return null;

    return (
      <View>
        <Text style={[styles.stepTitle, { color: colors.text }]}>
          Enter Details
        </Text>

        {/* Selected Method Card */}
        <View style={[styles.selectedMethodCard, { backgroundColor: colors.card }]}>
          <CreditCard size={20} color={colors.primary} strokeWidth={1.5} />
          <Text style={[styles.selectedMethodText, { color: colors.text }]}>
            {selectedMethod.name}
          </Text>
        </View>

        {/* Amount Input */}
        <View style={styles.inputGroup}>
          <Text style={[styles.inputLabel, { color: colors.text }]}>Amount *</Text>
          <View
            style={[
              styles.inputContainer,
              {
                backgroundColor: colors.card,
                borderColor:
                  form.errors.amount && form.touched.amount
                    ? colors.error
                    : colors.border,
              },
            ]}
          >
            <Text style={[styles.currencyPrefix, { color: colors.textMuted }]}>
              UGX
            </Text>
            <TextInput
              style={[styles.input, { color: colors.text }]}
              placeholder="Enter amount"
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
              value={form.values.amount}
              onChangeText={(value) => form.handleChange("amount", value)}
              onBlur={() => form.handleBlur("amount")}
              accessibilityLabel="Withdrawal amount"
              accessibilityHint="Enter the amount you want to withdraw"
            />
          </View>
          {form.errors.amount && form.touched.amount && (
            <View style={styles.errorRow} accessibilityRole="alert" accessibilityLiveRegion="assertive">
              <AlertCircle size={14} color={colors.error} strokeWidth={1.5} />
              <Text style={[styles.errorText, { color: colors.error }]}>
                {form.errors.amount}
              </Text>
            </View>
          )}
          <Text style={[styles.inputHint, { color: colors.textMuted }]}>
            Min: {formatCurrency(selectedMethod.minWithdrawal)} • Max:{" "}
            {formatCurrency(
              Math.min(selectedMethod.maxWithdrawal, walletBalance)
            )}
          </Text>
        </View>

        {/* Phone Number Input */}
        <View style={styles.inputGroup}>
          <Text style={[styles.inputLabel, { color: colors.text }]}>
            Phone Number *
          </Text>
          <View
            style={[
              styles.inputContainer,
              {
                backgroundColor: colors.card,
                borderColor:
                  form.errors.phoneNumber && form.touched.phoneNumber
                    ? colors.error
                    : colors.border,
              },
            ]}
          >
            <Phone size={20} color={colors.textMuted} strokeWidth={1.5} />
            <TextInput
              style={[styles.input, { color: colors.text }]}
              placeholder="+256 XXX XXX XXX"
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              value={form.values.phoneNumber}
              onChangeText={(value) => form.handleChange("phoneNumber", value)}
              onBlur={() => form.handleBlur("phoneNumber")}
              accessibilityLabel="Phone number"
              accessibilityHint="Enter the mobile money phone number"
            />
          </View>
          {form.errors.phoneNumber && form.touched.phoneNumber && (
            <View style={styles.errorRow} accessibilityRole="alert" accessibilityLiveRegion="assertive">
              <AlertCircle size={14} color={colors.error} strokeWidth={1.5} />
              <Text style={[styles.errorText, { color: colors.error }]}>
                {form.errors.phoneNumber}
              </Text>
            </View>
          )}
        </View>

        {/* Actions */}
        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={[styles.secondaryButton, { backgroundColor: colors.secondary }]}
            onPress={() => setStep(1)}
            accessibilityRole="button"
            accessibilityLabel="Back to payment method selection"
          >
            <Text style={[styles.buttonText, { color: colors.text }]}>Back</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.primaryButton, { backgroundColor: colors.primary }]}
            onPress={handleSubmit}
            accessibilityRole="button"
            accessibilityLabel="Continue to confirmation"
          >
            <Text style={[styles.buttonText, { color: colors.primaryText }]}>
              Continue
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderStep3 = (): React.ReactElement | null => {
    if (!selectedMethod) return null;

    return (
      <View>
        <Text style={[styles.stepTitle, { color: colors.text }]}>
          Confirm Withdrawal
        </Text>

        <View style={[styles.confirmCard, { backgroundColor: colors.card }]}>
          {/* Amount */}
          <View style={styles.confirmAmount}>
            <Text style={[styles.confirmLabel, { color: colors.textMuted }]}>
              Withdrawal Amount
            </Text>
            <Text style={[styles.confirmValue, { color: colors.text }]}>
              {formatCurrency(parseFloat(form.values.amount) || 0)}
            </Text>
          </View>

          {/* Details */}
          <View style={styles.confirmDetails}>
            <View style={styles.confirmRow}>
              <Text style={[styles.confirmDetailLabel, { color: colors.textMuted }]}>
                Payment Method
              </Text>
              <Text style={[styles.confirmDetailValue, { color: colors.text }]}>
                {selectedMethod.name}
              </Text>
            </View>

            <View style={styles.confirmRow}>
              <Text style={[styles.confirmDetailLabel, { color: colors.textMuted }]}>
                Phone Number
              </Text>
              <Text style={[styles.confirmDetailValue, { color: colors.text }]}>
                {form.values.phoneNumber}
              </Text>
            </View>

            <View style={styles.confirmRow}>
              <Text style={[styles.confirmDetailLabel, { color: colors.textMuted }]}>
                Processing Time
              </Text>
              <Text style={[styles.confirmDetailValue, { color: colors.text }]}>
                {selectedMethod.processingTime}
              </Text>
            </View>

            <View style={[styles.divider, { backgroundColor: colors.border }]} />

            <View style={styles.confirmRow}>
              <Text style={[styles.confirmTotalLabel, { color: colors.text }]}>
                New Balance
              </Text>
              <Text style={[styles.confirmTotalValue, { color: colors.text }]}>
                {formatCurrency(
                  Math.max(0, walletBalance -
                    (cashToPoints(parseFloat(form.values.amount || "0"), rewardConfig ?? undefined)))
                )}
              </Text>
            </View>

            {/* Show approximate UGX value of remaining balance */}
            {rewardConfig && (
              <View style={styles.confirmRow}>
                <Text style={[styles.confirmDetailLabel, { color: colors.textMuted }]}>
                  Points after withdrawal
                </Text>
                <Text
                  style={[styles.confirmDetailValue, { color: colors.textMuted }]}
                  accessibilityLiveRegion="polite"
                >
                  {Math.max(0, userPoints - (cashToPoints(parseFloat(form.values.amount || "0"), rewardConfig ?? undefined)))} pts
                </Text>
              </View>
            )}
          </View>
        </View>

        {/* Actions */}
        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={[styles.secondaryButton, { backgroundColor: colors.secondary }]}
            onPress={() => setStep(2)}
            disabled={redeemMutation.isPending}
            accessibilityRole="button"
            accessibilityLabel="Back to enter details"
          >
            <Text style={[styles.buttonText, { color: colors.text }]}>Back</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.primaryButton, { backgroundColor: colors.primary }]}
            onPress={handleConfirm}
            disabled={redeemMutation.isPending}
            accessibilityRole="button"
            accessibilityLabel="Confirm withdrawal"
          >
            {redeemMutation.isPending ? (
              <ActivityIndicator size="small" color={colors.primaryText} />
            ) : (
              <Text style={[styles.buttonText, { color: colors.primaryText }]}>
                Confirm Withdrawal
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderStep4 = (): React.ReactElement | null => {
    if (!selectedMethod) return null;
    const withdrawnAmount = confirmedCashValue ?? (parseFloat(form.values.amount) || 0);
    const maskedPhone =
      form.values.phoneNumber.length >= 4
        ? `***${form.values.phoneNumber.slice(-4)}`
        : form.values.phoneNumber;

    // Use the optimistically-updated walletBalance (already deducted by onMutate)
    const displayBalance = walletBalance;

    return (
      <Animated.View entering={FadeIn.duration(350)} style={styles.successContainer}>
        {/* Success icon with animated pulsing ring */}
        <View style={styles.successIconWrapper}>
          <SuccessPulseRing color={colors.success} />
          <View style={[styles.successIcon, { backgroundColor: `${colors.success}20` }]} importantForAccessibility="no">
            <CheckCircle size={48} color={colors.success} strokeWidth={1.5} />
          </View>
        </View>

        <Text
          style={[styles.successTitle, { color: colors.text }]}
          accessibilityRole="header"
          accessibilityLiveRegion="assertive"
        >
          Withdrawal Initiated
        </Text>

        {/* Amount hero */}
        <Text style={[styles.successHeroAmount, { color: colors.text }]}>
          {formatCurrency(withdrawnAmount)}
        </Text>

        {/* Pending status badge */}
        <View style={[styles.pendingBadge, { backgroundColor: `${colors.warning}15` }]}>
          <Clock size={14} color={colors.warning} strokeWidth={2} />
          <Text style={[styles.pendingText, { color: colors.warning }]}>
            Processing — arrives within {selectedMethod.processingTime}
          </Text>
        </View>

        {/* Mini receipt */}
        <Animated.View
          entering={FadeInDown.delay(150).duration(300)}
          style={[styles.receiptCard, { backgroundColor: colors.card, borderColor: colors.border }]}
          accessibilityRole="summary"
          accessibilityLabel={`Receipt: ${formatCurrency(withdrawnAmount)} to ${selectedMethod.name} ${maskedPhone}`}
        >
          <View style={styles.receiptRow}>
            <Text style={[styles.receiptLabel, { color: colors.textMuted }]}>Method</Text>
            <Text style={[styles.receiptValue, { color: colors.text }]}>{selectedMethod.name}</Text>
          </View>
          <View style={[styles.receiptDivider, { backgroundColor: colors.border }]} />
          <View style={styles.receiptRow}>
            <Text style={[styles.receiptLabel, { color: colors.textMuted }]}>Phone</Text>
            <Text style={[styles.receiptValue, { color: colors.text }]}>{maskedPhone}</Text>
          </View>
          <View style={[styles.receiptDivider, { backgroundColor: colors.border }]} />
          <View style={styles.receiptRow}>
            <Text style={[styles.receiptLabel, { color: colors.textMuted }]}>Points Deducted</Text>
            <Text
              style={[styles.receiptValue, { color: colors.error }]}
              accessibilityLiveRegion="polite"
              accessibilityLabel={`Points deducted: ${confirmedPointsDeducted ?? cashToPoints(parseFloat(form.values.amount || "0"), rewardConfig ?? undefined)}`}
            >
              -{confirmedPointsDeducted ?? cashToPoints(parseFloat(form.values.amount || "0"), rewardConfig ?? undefined)} pts
            </Text>
          </View>
          <View style={[styles.receiptDivider, { backgroundColor: colors.border }]} />
          <View style={styles.receiptRow}>
            <Text style={[styles.receiptLabel, { color: colors.textMuted }]}>Remaining Balance</Text>
            <Text
              style={[styles.receiptValue, { color: colors.text }]}
              accessibilityLiveRegion="polite"
              accessibilityLabel={`Remaining balance: ${displayBalance} points`}
            >
              {displayBalance} pts
            </Text>
          </View>
          {transactionRef && (
            <>
              <View style={[styles.receiptDivider, { backgroundColor: colors.border }]} />
              <TouchableOpacity
                style={styles.receiptRow}
                onPress={async () => {
                  await Clipboard.setStringAsync(transactionRef);
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                }}
                activeOpacity={0.6}
                accessibilityRole="button"
                accessibilityLabel={`Copy reference ${transactionRef}`}
                accessibilityHint="Tap to copy transaction reference"
              >
                <Text style={[styles.receiptLabel, { color: colors.textMuted }]}>Reference</Text>
                <View style={styles.refValueRow}>
                  <Text
                    style={[styles.receiptValue, { color: colors.text }]}
                    numberOfLines={1}
                    ellipsizeMode="middle"
                  >
                    {transactionRef.length > 14
                      ? `${transactionRef.slice(0, 6)}…${transactionRef.slice(-6)}`
                      : transactionRef}
                  </Text>
                  <Copy size={14} color={colors.textMuted} strokeWidth={1.5} />
                </View>
              </TouchableOpacity>
            </>
          )}
        </Animated.View>

        {/* CTA buttons */}
        <Animated.View entering={FadeInDown.delay(300).duration(300)} style={styles.successActionsColumn}>
          <TouchableOpacity
            style={[styles.doneButton, { backgroundColor: colors.primary }]}
            onPress={handleDone}
            accessibilityRole="button"
            accessibilityLabel="Done, return to previous screen"
          >
            <Text style={[styles.buttonText, { color: colors.primaryText }]}>Done</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.secondaryOutlineButton, { borderColor: colors.border }]}
            onPress={() => {
              router.replace("/(tabs)/transactions" as any);
            }}
            accessibilityRole="button"
            accessibilityLabel="View your transactions"
          >
            <Text style={[styles.secondaryOutlineText, { color: colors.primary }]}>
              View Transactions
            </Text>
            <ArrowUpRight size={16} color={colors.primary} strokeWidth={2} />
          </TouchableOpacity>
        </Animated.View>
      </Animated.View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar style={statusBarStyle} animated />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? insets.top + 50 : 0}
      >
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingTop: insets.top + 20,
              paddingBottom: insets.bottom + 20,
            },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerRow}>
              <Text style={[styles.headerTitle, { color: colors.text }]}>
                Withdraw
              </Text>
              <NotificationBell
                count={unreadCount ?? 0}
                onPress={() => router.push("/notifications" as Href)}
              />
            </View>
            <Text
              style={[styles.headerSubtitle, { color: colors.textMuted }]}
              accessibilityLiveRegion="polite"
              accessibilityLabel={`Available balance: ${userPoints} points${pointsCashValue > 0 ? `, worth approximately ${formatCurrency(pointsCashValue)}` : ''}`}
            >
              Available: {userPoints} pts {pointsCashValue > 0 ? `(\u2248 ${formatCurrency(pointsCashValue)})` : ''}
            </Text>
          </View>

          {/* Step Indicator */}
          {renderStepIndicator()}

          {/* Step Content */}
          {step === 1 && renderStep1()}
          {step === 2 && renderStep2()}
          {step === 3 && renderStep3()}
          {step === 4 && renderStep4()}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
  },
  header: {
    marginBottom: 24,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  headerTitle: {
    fontFamily: "Roboto_700Bold",
    fontSize: 28,
  },
  headerSubtitle: {
    fontFamily: "Roboto_400Regular",
    fontSize: 14,
    marginTop: 4,
  },
  stepIndicator: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 32,
  },
  stepBar: {
    flex: 1,
    height: 4,
    marginHorizontal: 4,
    borderRadius: 2,
  },
  stepContent: {
    gap: 12,
  },
  stepTitle: {
    fontFamily: "Roboto_700Bold",
    fontSize: 20,
    marginBottom: 12,
  },
  methodsList: {
    gap: 12,
  },
  methodCard: {
    borderRadius: 16,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
  },
  methodIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  methodInfo: {
    flex: 1,
  },
  methodName: {
    fontFamily: "Roboto_700Bold",
    fontSize: 16,
    marginBottom: 4,
  },
  methodDetails: {
    fontFamily: "Roboto_400Regular",
    fontSize: 12,
  },
  selectedMethodCard: {
    borderRadius: 16,
    padding: 16,
    marginBottom: 24,
    flexDirection: "row",
    alignItems: "center",
  },
  selectedMethodText: {
    fontFamily: "Roboto_500Medium",
    fontSize: 15,
    marginLeft: 8,
  },
  inputGroup: {
    marginBottom: 20,
  },
  inputLabel: {
    fontFamily: "Roboto_500Medium",
    fontSize: 14,
    marginBottom: 8,
  },
  inputContainer: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 16,
  },
  input: {
    flex: 1,
    fontFamily: "Roboto_400Regular",
    fontSize: 15,
    paddingVertical: 12,
    marginLeft: 8,
  },
  currencyPrefix: {
    fontFamily: "Roboto_500Medium",
    fontSize: 14,
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
  },
  errorText: {
    fontFamily: "Roboto_400Regular",
    fontSize: 12,
    marginLeft: 4,
  },
  inputHint: {
    fontFamily: "Roboto_400Regular",
    fontSize: 12,
    marginTop: 8,
  },
  actionsRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 12,
  },
  secondaryButton: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
  },
  primaryButton: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
  },
  buttonText: {
    fontFamily: "Roboto_700Bold",
    fontSize: 15,
  },
  confirmCard: {
    borderRadius: 16,
    padding: 20,
    marginBottom: 32,
  },
  confirmAmount: {
    alignItems: "center",
    marginBottom: 24,
  },
  confirmLabel: {
    fontFamily: "Roboto_400Regular",
    fontSize: 14,
    marginBottom: 8,
  },
  confirmValue: {
    fontFamily: "Roboto_700Bold",
    fontSize: 36,
  },
  confirmDetails: {
    gap: 16,
  },
  confirmRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  confirmDetailLabel: {
    fontFamily: "Roboto_400Regular",
    fontSize: 14,
  },
  confirmDetailValue: {
    fontFamily: "Roboto_500Medium",
    fontSize: 14,
  },
  divider: {
    height: 1,
    marginVertical: 8,
  },
  confirmTotalLabel: {
    fontFamily: "Roboto_700Bold",
    fontSize: 16,
  },
  confirmTotalValue: {
    fontFamily: "Roboto_700Bold",
    fontSize: 16,
  },
  successContainer: {
    alignItems: "center",
    paddingVertical: 32,
  },
  successIconWrapper: {
    alignItems: "center",
    justifyContent: "center",
    width: 96,
    height: 96,
    marginBottom: 16,
  },
  pulseRing: {
    position: "absolute",
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 3,
  },
  successIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  successTitle: {
    fontFamily: "Roboto_700Bold",
    fontSize: 22,
    marginBottom: 4,
  },
  successHeroAmount: {
    fontFamily: "Roboto_700Bold",
    fontSize: 36,
    marginBottom: 12,
  },
  pendingBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    marginBottom: 20,
  },
  pendingText: {
    fontFamily: "Roboto_500Medium",
    fontSize: 13,
  },
  receiptCard: {
    width: "100%",
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 6,
    marginBottom: 24,
  },
  receiptRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 4,
  },
  receiptLabel: {
    fontFamily: "Roboto_400Regular",
    fontSize: 14,
  },
  receiptValue: {
    fontFamily: "Roboto_700Bold",
    fontSize: 14,
  },
  receiptDivider: {
    height: StyleSheet.hairlineWidth,
  },
  refValueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  successActionsColumn: {
    width: "100%",
    gap: 12,
  },
  secondaryOutlineButton: {
    width: "100%",
    borderRadius: 12,
    paddingVertical: 14,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  secondaryOutlineText: {
    fontFamily: "Roboto_700Bold",
    fontSize: 15,
  },
  doneButton: {
    width: "100%",
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
  },
});
