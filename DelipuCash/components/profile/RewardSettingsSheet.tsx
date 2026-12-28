/**
 * RewardSettingsSheet — Admin bottom sheet for configuring reward rates
 *
 * Allows ADMIN users to update:
 * - Points awarded per completed survey
 * - Points-to-cash conversion rate (UGX per N points)
 * - Minimum withdrawal threshold (points)
 *
 * Design: Follows the RedemptionModal bottom-sheet pattern with BlurView
 * backdrop, SlideInDown animation, and WCAG 2.2 AA accessibility.
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  ScrollView,
  AccessibilityInfo,
  Platform,
  Pressable,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  interpolateColor,
} from 'react-native-reanimated';
import { useReducedMotion } from '@/utils/accessibility';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { BlurView } from 'expo-blur';
import {
  X,
  Settings2,
  AlertCircle,
  Coins,
  ArrowRightLeft,
  Wallet,
  Sparkles,
  Users,
  Gift,
} from 'lucide-react-native';
import * as Haptics from '@/utils/haptics';

import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  BORDER_WIDTH,
  SHADOWS,
  withAlpha,
  COMPONENT_SIZE,
} from '@/utils/theme';
import { PrimaryButton } from '@/components/PrimaryButton';
import {
  useRewardConfig,
  useUpdateRewardConfig,
  REWARD_CONFIG_BOUNDS,
  MAX_UGX_PER_POINT_RATIO,
  type RewardConfig,
} from '@/services/configHooks';

// ============================================================================
// TYPES
// ============================================================================

type RewardTab = 'points' | 'rewards';
type RewardFieldKey = keyof RewardConfig;

export interface RewardSettingsSheetProps {
  visible: boolean;
  onClose: () => void;
}

// ============================================================================
// COMPONENT
// ============================================================================

export function RewardSettingsSheet({ visible, onClose }: RewardSettingsSheetProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const { colors, isDark } = useTheme();
  const { isTablet, sheetMaxWidth } = useResponsiveLayout();
  const sheetMaxHeight = Math.round(Math.min(windowHeight * 0.88, windowHeight - insets.top - SPACING.xl));
  const { data: config, isLoading, isPlaceholderData } = useRewardConfig();
  const updateConfig = useUpdateRewardConfig();
  const isSavingRef = useRef(false);
  const wasVisibleRef = useRef(false);
  const dirtyFieldsRef = useRef<Set<RewardFieldKey>>(new Set());

  // Local form state
  const [pointsPerSurvey, setPointsPerSurvey] = useState('');
  const [cashNumerator, setCashNumerator] = useState('');
  const [cashDenominator, setCashDenominator] = useState('');
  const [minWithdrawal, setMinWithdrawal] = useState('');
  const [defaultRegularReward, setDefaultRegularReward] = useState('');
  const [defaultInstantReward, setDefaultInstantReward] = useState('');
  const [referralBonus, setReferralBonus] = useState('');
  const [dirtyFields, setDirtyFields] = useState<Set<RewardFieldKey>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<RewardTab>('points');

  const markFieldDirty = useCallback((key: RewardFieldKey) => {
    if (dirtyFieldsRef.current.has(key)) return;
    dirtyFieldsRef.current.add(key);
    setDirtyFields(new Set(dirtyFieldsRef.current));
  }, []);

  const updatePointsPerSurvey = useCallback((text: string) => {
    markFieldDirty('surveyCompletionPoints');
    setPointsPerSurvey(text);
  }, [markFieldDirty]);
  const updateCashNumerator = useCallback((text: string) => {
    markFieldDirty('pointsToCashNumerator');
    setCashNumerator(text);
  }, [markFieldDirty]);
  const updateCashDenominator = useCallback((text: string) => {
    markFieldDirty('pointsToCashDenominator');
    setCashDenominator(text);
  }, [markFieldDirty]);
  const updateMinWithdrawal = useCallback((text: string) => {
    markFieldDirty('minWithdrawalPoints');
    setMinWithdrawal(text);
  }, [markFieldDirty]);
  const updateDefaultRegularReward = useCallback((text: string) => {
    markFieldDirty('defaultRegularRewardAmount');
    setDefaultRegularReward(text);
  }, [markFieldDirty]);
  const updateDefaultInstantReward = useCallback((text: string) => {
    markFieldDirty('defaultInstantRewardAmount');
    setDefaultInstantReward(text);
  }, [markFieldDirty]);
  const updateReferralBonus = useCallback((text: string) => {
    markFieldDirty('referralBonusPoints');
    setReferralBonus(text);
  }, [markFieldDirty]);

  const changedFields = useMemo<Partial<RewardConfig>>(() => {
    const diff: Partial<RewardConfig> = {};
    if (!config) return diff;
    const rawValues: Record<RewardFieldKey, string> = {
      surveyCompletionPoints: pointsPerSurvey,
      pointsToCashNumerator: cashNumerator,
      pointsToCashDenominator: cashDenominator,
      minWithdrawalPoints: minWithdrawal,
      defaultRegularRewardAmount: defaultRegularReward,
      defaultInstantRewardAmount: defaultInstantReward,
      referralBonusPoints: referralBonus,
    };
    for (const key of dirtyFields) {
      const raw = rawValues[key].trim();
      if (raw !== String(config[key])) {
        diff[key] = raw === '' ? Number.NaN : Number(raw);
      }
    }
    if ('pointsToCashNumerator' in diff || 'pointsToCashDenominator' in diff) {
      const numRaw = cashNumerator.trim();
      const denRaw = cashDenominator.trim();
      diff.pointsToCashNumerator = numRaw === '' ? Number.NaN : Number(numRaw);
      diff.pointsToCashDenominator = denRaw === '' ? Number.NaN : Number(denRaw);
    }
    return diff;
  }, [
    config,
    dirtyFields,
    pointsPerSurvey,
    cashNumerator,
    cashDenominator,
    minWithdrawal,
    defaultRegularReward,
    defaultInstantReward,
    referralBonus,
  ]);

  const hasChanges = Object.keys(changedFields).length > 0;

  useEffect(() => {
    const justOpened = visible && !wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (!visible) {
      dirtyFieldsRef.current.clear();
      setDirtyFields(new Set());
      setError(null);
      return;
    }
    if (!config) return;
    if (justOpened) {
      dirtyFieldsRef.current.clear();
      setDirtyFields(new Set());
      setPointsPerSurvey(String(config.surveyCompletionPoints));
      setCashNumerator(String(config.pointsToCashNumerator));
      setCashDenominator(String(config.pointsToCashDenominator));
      setMinWithdrawal(String(config.minWithdrawalPoints));
      setDefaultRegularReward(String(config.defaultRegularRewardAmount));
      setDefaultInstantReward(String(config.defaultInstantRewardAmount));
      setReferralBonus(String(config.referralBonusPoints));
      setError(null);
      return;
    }
    if (!dirtyFieldsRef.current.has('surveyCompletionPoints')) {
      setPointsPerSurvey(String(config.surveyCompletionPoints));
    }
    if (!dirtyFieldsRef.current.has('pointsToCashNumerator')) {
      setCashNumerator(String(config.pointsToCashNumerator));
    }
    if (!dirtyFieldsRef.current.has('pointsToCashDenominator')) {
      setCashDenominator(String(config.pointsToCashDenominator));
    }
    if (!dirtyFieldsRef.current.has('minWithdrawalPoints')) {
      setMinWithdrawal(String(config.minWithdrawalPoints));
    }
    if (!dirtyFieldsRef.current.has('defaultRegularRewardAmount')) {
      setDefaultRegularReward(String(config.defaultRegularRewardAmount));
    }
    if (!dirtyFieldsRef.current.has('defaultInstantRewardAmount')) {
      setDefaultInstantReward(String(config.defaultInstantRewardAmount));
    }
    if (!dirtyFieldsRef.current.has('referralBonusPoints')) {
      setReferralBonus(String(config.referralBonusPoints));
    }
  }, [visible, config]);

  // Live preview of the rate
  const previewText = useMemo(() => {
    const num = Number(cashNumerator);
    const den = Number(cashDenominator);
    if (!den || den <= 0 || !num || num <= 0) return null;
    const perPoint = num / den;
    return `${den} points = ${num.toLocaleString()} UGX (${perPoint.toLocaleString()} UGX/point)`;
  }, [cashNumerator, cashDenominator]);

  // Reward default previews
  const regularRewardPreview = useMemo(() => {
    const ugx = Number(defaultRegularReward);
    const den = Number(cashDenominator);
    const num = Number(cashNumerator);
    if (!ugx || ugx <= 0 || !den || !num) return null;
    const pts = Math.ceil((ugx * den) / num);
    return `${ugx.toLocaleString()} UGX = ${pts} points per regular question`;
  }, [defaultRegularReward, cashNumerator, cashDenominator]);

  const instantRewardPreview = useMemo(() => {
    const ugx = Number(defaultInstantReward);
    const den = Number(cashDenominator);
    const num = Number(cashNumerator);
    if (!ugx || ugx <= 0 || !den || !num) return null;
    const pts = Math.ceil((ugx * den) / num);
    return `${ugx.toLocaleString()} UGX = ${pts} points per instant question`;
  }, [defaultInstantReward, cashNumerator, cashDenominator]);

  // Referral bonus preview
  const referralBonusPreview = useMemo(() => {
    const pts = Number(referralBonus);
    const num = Number(cashNumerator);
    const den = Number(cashDenominator);
    if (!pts || pts <= 0 || !num || !den || den <= 0) return null;
    const ugx = Math.floor((pts * num) / den);
    return `${pts} points = ${ugx.toLocaleString()} UGX per referral (each party)`;
  }, [referralBonus, cashNumerator, cashDenominator]);

  // Withdrawal preview
  const withdrawalPreview = useMemo(() => {
    const min = Number(minWithdrawal);
    const num = Number(cashNumerator);
    const den = Number(cashDenominator);
    if (!min || min <= 0 || !num || !den || den <= 0) return null;
    const ugx = Math.floor((min * num) / den);
    return `${min} points = ${ugx.toLocaleString()} UGX minimum`;
  }, [minWithdrawal, cashNumerator, cashDenominator]);

  const handleTabChange = useCallback((tab: RewardTab) => {
    setActiveTab(tab);
    setError(null);
  }, []);

  const validate = useCallback((): boolean => {
    const checkIntBound = (
      raw: string,
      bounds: readonly [number, number],
      tab: RewardTab,
      label: string,
    ): number | null => {
      const trimmed = raw.trim();
      if (!/^\d+$/.test(trimmed)) {
        setActiveTab(tab);
        setError(`${label} must be a whole number between ${bounds[0].toLocaleString()} and ${bounds[1].toLocaleString()}.`);
        return null;
      }
      const value = Number(trimmed);
      if (!Number.isSafeInteger(value) || value < bounds[0] || value > bounds[1]) {
        setActiveTab(tab);
        setError(`${label} must be between ${bounds[0].toLocaleString()} and ${bounds[1].toLocaleString()}.`);
        return null;
      }
      return value;
    };

    if ('surveyCompletionPoints' in changedFields) {
      const pps = checkIntBound(pointsPerSurvey, REWARD_CONFIG_BOUNDS.surveyCompletionPoints, 'points', 'Points per survey');
      if (pps === null) return false;
    }
    if ('pointsToCashNumerator' in changedFields || 'pointsToCashDenominator' in changedFields) {
      const cn = checkIntBound(cashNumerator, REWARD_CONFIG_BOUNDS.pointsToCashNumerator, 'points', 'Cash amount (UGX)');
      if (cn === null) return false;
      const cd = checkIntBound(cashDenominator, REWARD_CONFIG_BOUNDS.pointsToCashDenominator, 'points', 'Points count');
      if (cd === null) return false;
      if (cn / cd > MAX_UGX_PER_POINT_RATIO) {
        setActiveTab('points');
        setError(`Exchange rate cannot exceed ${MAX_UGX_PER_POINT_RATIO.toLocaleString()} UGX per point.`);
        return false;
      }
    }
    if ('minWithdrawalPoints' in changedFields) {
      const mw = checkIntBound(minWithdrawal, REWARD_CONFIG_BOUNDS.minWithdrawalPoints, 'points', 'Minimum withdrawal');
      if (mw === null) return false;
    }
    if ('defaultRegularRewardAmount' in changedFields) {
      const drr = checkIntBound(defaultRegularReward, REWARD_CONFIG_BOUNDS.defaultRegularRewardAmount, 'rewards', 'Default regular reward (UGX)');
      if (drr === null) return false;
    }
    if ('defaultInstantRewardAmount' in changedFields) {
      const dir = checkIntBound(defaultInstantReward, REWARD_CONFIG_BOUNDS.defaultInstantRewardAmount, 'rewards', 'Default instant reward (UGX)');
      if (dir === null) return false;
    }
    if ('referralBonusPoints' in changedFields) {
      const rb = checkIntBound(referralBonus, REWARD_CONFIG_BOUNDS.referralBonusPoints, 'rewards', 'Referral bonus (points)');
      if (rb === null) return false;
    }

    setError(null);
    return true;
  }, [changedFields, pointsPerSurvey, cashNumerator, cashDenominator, minWithdrawal, defaultRegularReward, defaultInstantReward, referralBonus]);

  const handleSave = useCallback(async () => {
    if (isSavingRef.current || updateConfig.isPending || !hasChanges) return;
    if (!validate()) return;

    isSavingRef.current = true;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    try {
      await updateConfig.mutateAsync(changedFields);

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      AccessibilityInfo.announceForAccessibility('Reward settings saved successfully');
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to save settings.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      isSavingRef.current = false;
    }
  }, [hasChanges, validate, changedFields, updateConfig, onClose]);

  const handleClose = useCallback(() => {
    if (!updateConfig.isPending && !isSavingRef.current) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onClose();
    }
  }, [updateConfig.isPending, onClose]);

  const isSaveDisabled = !hasChanges || updateConfig.isPending || isLoading || isPlaceholderData;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={handleClose}
      statusBarTranslucent
      navigationBarTranslucent
      accessibilityViewIsModal
    >
      <KeyboardAvoidingView
        style={[styles.root, { paddingTop: insets.top + SPACING.sm }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
      >
        <Animated.View
          entering={reduceMotion ? undefined : FadeIn.duration(200)}
          exiting={reduceMotion ? undefined : FadeOut.duration(150)}
          style={StyleSheet.absoluteFill}
        >
          <Pressable
            accessible={false}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: isDark ? 'rgba(0,0,0,0.55)' : 'rgba(0,0,0,0.35)' },
            ]}
            onPress={handleClose}
          >
            <BlurView intensity={isDark ? 40 : 25} tint={isDark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
          </Pressable>
        </Animated.View>

        {/* Sheet */}
        <Animated.View
          entering={reduceMotion ? undefined : SlideInDown.springify().damping(20).stiffness(200)}
          exiting={reduceMotion ? undefined : SlideOutDown.duration(200)}
          style={[
            styles.sheet,
            isTablet && { maxWidth: sheetMaxWidth, alignSelf: 'center', width: '100%' },
            { backgroundColor: colors.card, maxHeight: sheetMaxHeight, overflow: 'hidden' },
          ]}
        >
          <View style={[styles.header, { borderBottomColor: withAlpha(colors.border, 0.3) }]}>
            <View style={[styles.iconBg, { backgroundColor: withAlpha('#FF9800', 0.12) }]}>
              <Settings2 size={22} color="#FF9800" />
            </View>
            <View style={styles.headerText}>
              <Text style={[styles.title, { color: colors.text }]}>Reward Settings</Text>
              <Text style={[styles.subtitle, { color: colors.textMuted }]}>
                Configure points, reward defaults and rates
              </Text>
            </View>
            <Pressable
              onPress={handleClose}
              style={[styles.closeBtn, { backgroundColor: withAlpha(colors.text, 0.08) }]}
              accessibilityRole="button"
              accessibilityLabel="Close settings"
              hitSlop={8}
            >
              <X size={18} color={colors.text} />
            </Pressable>
          </View>

          {/* Tab Switcher */}
          <View style={styles.tabSwitcherContainer}>
            <RewardTabSwitcher
              activeTab={activeTab}
              onTabChange={handleTabChange}
              colors={colors}
              isDark={isDark}
            />
          </View>

          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {activeTab === 'points' ? (
              <>
                {/* Points per survey */}
                <SettingField
                  icon={<Coins size={18} color={colors.primary} />}
                  label="Points per completed survey"
                  hint="How many points a user earns for each survey"
                  value={pointsPerSurvey}
                  onChangeText={updatePointsPerSurvey}
                  editable={!updateConfig.isPending}
                  colors={colors}
                />

                {/* Conversion rate */}
                <View style={styles.fieldGroup}>
                  <View style={styles.fieldHeader}>
                    <ArrowRightLeft size={18} color={colors.primary} />
                    <Text style={[styles.fieldLabel, { color: colors.text }]}>
                      Cash conversion rate
                    </Text>
                  </View>
                  <Text style={[styles.fieldHint, { color: colors.textMuted }]}>
                    How much UGX users get per N points
                  </Text>
                  <View style={styles.rateRow}>
                    <View style={styles.rateInput}>
                      <Text style={[styles.rateLabel, { color: colors.textSecondary }]}>UGX</Text>
                      <TextInput
                        style={[styles.input, {
                          color: colors.text,
                          backgroundColor: withAlpha(colors.text, 0.04),
                          borderColor: withAlpha(colors.border, 0.3),
                        }]}
                        value={cashNumerator}
                        onChangeText={updateCashNumerator}
                        editable={!updateConfig.isPending}
                        keyboardType="number-pad"
                        accessibilityLabel="UGX amount"
                        accessibilityHint="Cash amount users receive"
                      />
                    </View>
                    <Text style={[styles.rateSeparator, { color: colors.textMuted }]}>per</Text>
                    <View style={styles.rateInput}>
                      <Text style={[styles.rateLabel, { color: colors.textSecondary }]}>Points</Text>
                      <TextInput
                        style={[styles.input, {
                          color: colors.text,
                          backgroundColor: withAlpha(colors.text, 0.04),
                          borderColor: withAlpha(colors.border, 0.3),
                        }]}
                        value={cashDenominator}
                        onChangeText={updateCashDenominator}
                        editable={!updateConfig.isPending}
                        keyboardType="number-pad"
                        accessibilityLabel="Points count"
                        accessibilityHint="Number of points for the cash amount"
                      />
                    </View>
                  </View>
                  {previewText && (
                    <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(200)}>
                      <Text style={[styles.previewText, { color: colors.success }]}>
                        {previewText}
                      </Text>
                    </Animated.View>
                  )}
                </View>

                {/* Minimum withdrawal */}
                <SettingField
                  icon={<Wallet size={18} color={colors.primary} />}
                  label="Minimum withdrawal (points)"
                  hint="Users must reach this many points before withdrawing"
                  value={minWithdrawal}
                  onChangeText={updateMinWithdrawal}
                  editable={!updateConfig.isPending}
                  colors={colors}
                />

                {withdrawalPreview && (
                  <View style={[styles.previewCard, { backgroundColor: withAlpha(colors.primary, 0.06) }]}>
                    <Text style={[styles.previewCardText, { color: colors.primary }]}>
                      {withdrawalPreview}
                    </Text>
                  </View>
                )}
              </>
            ) : (
              <>
                {/* Default regular reward */}
                <SettingField
                  icon={<Coins size={18} color="#4CAF50" />}
                  label="Default regular reward (UGX)"
                  hint="Auto-filled when creating regular reward questions"
                  value={defaultRegularReward}
                  onChangeText={updateDefaultRegularReward}
                  editable={!updateConfig.isPending}
                  colors={colors}
                />
                {regularRewardPreview && (
                  <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(200)} style={{ marginTop: -SPACING.sm }}>
                    <Text style={[styles.previewText, { color: colors.success }]}>
                      {regularRewardPreview}
                    </Text>
                  </Animated.View>
                )}

                {/* Default instant reward */}
                <SettingField
                  icon={<Sparkles size={18} color="#FF9800" />}
                  label="Default instant reward (UGX)"
                  hint="Auto-filled when creating instant reward questions"
                  value={defaultInstantReward}
                  onChangeText={updateDefaultInstantReward}
                  editable={!updateConfig.isPending}
                  colors={colors}
                />
                {instantRewardPreview && (
                  <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(200)} style={{ marginTop: -SPACING.sm }}>
                    <Text style={[styles.previewText, { color: colors.success }]}>
                      {instantRewardPreview}
                    </Text>
                  </Animated.View>
                )}

                {/* Referral bonus */}
                <SettingField
                  icon={<Users size={18} color="#9C27B0" />}
                  label="Referral bonus (points)"
                  hint="Points awarded to both referrer and new user on signup"
                  value={referralBonus}
                  onChangeText={updateReferralBonus}
                  editable={!updateConfig.isPending}
                  colors={colors}
                />
                {referralBonusPreview && (
                  <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(200)} style={{ marginTop: -SPACING.sm }}>
                    <Text style={[styles.previewText, { color: colors.success }]}>
                      {referralBonusPreview}
                    </Text>
                  </Animated.View>
                )}
              </>
            )}

            {/* Error */}
            {error && (
              <Animated.View
                entering={reduceMotion ? undefined : FadeIn.duration(200)}
                style={[styles.errorBanner, { backgroundColor: withAlpha(colors.error, 0.08) }]}
                accessibilityRole="alert"
                accessibilityLiveRegion="assertive"
              >
                <AlertCircle size={16} color={colors.error} />
                <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
              </Animated.View>
            )}
          </ScrollView>

          {/* Footer */}
          <View
            style={[
              styles.footer,
              {
                borderTopColor: withAlpha(colors.border, 0.3),
                paddingBottom: Math.max(SPACING.lg, insets.bottom + SPACING.sm),
              },
            ]}
          >
            <PrimaryButton
              title={updateConfig.isPending ? 'Saving...' : 'Save Changes'}
              onPress={handleSave}
              disabled={isSaveDisabled}
              loading={updateConfig.isPending}
              accessibilityState={{ disabled: isSaveDisabled, busy: updateConfig.isPending }}
              style={styles.saveButton}
            />
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ============================================================================
// REWARD TAB SWITCHER SUB-COMPONENT
// ============================================================================

const TAB_SPRING_CONFIG = { damping: 20, stiffness: 300 };
const MIN_TOUCH_TARGET = 48;
const TAB_TRACK_PADDING = 3;

interface RewardTabSwitcherProps {
  activeTab: RewardTab;
  onTabChange: (tab: RewardTab) => void;
  colors: ReturnType<typeof useTheme>['colors'];
  isDark: boolean;
}

const RewardTabSwitcher = React.memo<RewardTabSwitcherProps>(({
  activeTab,
  onTabChange,
  colors,
  isDark,
}) => {
  const reduceMotion = useReducedMotion();
  const indicatorPos = useSharedValue(activeTab === 'rewards' ? 1 : 0);
  const tabWidth = useSharedValue(0);

  useEffect(() => {
    const target = activeTab === 'rewards' ? 1 : 0;
    indicatorPos.value = reduceMotion
      ? target
      : withSpring(target, TAB_SPRING_CONFIG);
  }, [activeTab, indicatorPos, reduceMotion]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextWidth = Math.max(
        0,
        (event.nativeEvent.layout.width - (TAB_TRACK_PADDING + BORDER_WIDTH.thin) * 2) / 2,
      );
      tabWidth.value = nextWidth;
    },
    [tabWidth],
  );

  const handleTabPress = useCallback((tab: RewardTab) => {
    if (tab === activeTab) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    AccessibilityInfo.announceForAccessibility(
      tab === 'points' ? 'Showing points and rates settings' : 'Showing rewards and referrals settings'
    );
    onTabChange(tab);
  }, [activeTab, onTabChange]);

  const indicatorStyle = useAnimatedStyle(() => ({
    width: tabWidth.value > 0 ? tabWidth.value : '50%',
    opacity: tabWidth.value > 0 ? 1 : 0,
    transform: [{ translateX: indicatorPos.value * tabWidth.value }],
  }));

  const pointsTextStyle = useAnimatedStyle(() => ({
    color: interpolateColor(
      indicatorPos.value,
      [0, 1],
      [colors.text, colors.textSecondary]
    ),
  }));

  const rewardsTextStyle = useAnimatedStyle(() => ({
    color: interpolateColor(
      indicatorPos.value,
      [0, 1],
      [colors.textSecondary, colors.text]
    ),
  }));

  const pillBg = isDark ? colors.surfaceHighest : colors.card;

  return (
    <View
      role="tablist"
      onLayout={handleLayout}
      accessibilityLabel="Reward settings category tabs"
      style={[tabStyles.container, { backgroundColor: colors.surfaceSubtle, borderColor: colors.borderStrong }]}
    >
      <Animated.View
        style={[
          tabStyles.indicator,
          { backgroundColor: pillBg, elevation: isDark ? 0 : 2 },
          indicatorStyle,
        ]}
      />

      <Pressable
        style={tabStyles.tab}
        onPress={() => handleTabPress('points')}
        accessibilityRole="tab"
        accessibilityState={{ selected: activeTab === 'points' }}
        accessibilityLabel="Points and Rates"
        accessibilityHint="Show points and conversion rate settings"
      >
        <Coins
          size={16}
          color={activeTab === 'points' ? colors.text : withAlpha(colors.text, 0.45)}
          strokeWidth={2}
        />
        <Animated.Text style={[tabStyles.tabText, pointsTextStyle]}>
          Points & Rates
        </Animated.Text>
      </Pressable>

      <Pressable
        style={tabStyles.tab}
        onPress={() => handleTabPress('rewards')}
        accessibilityRole="tab"
        accessibilityState={{ selected: activeTab === 'rewards' }}
        accessibilityLabel="Rewards and Referrals"
        accessibilityHint="Show reward defaults and referral bonus settings"
      >
        <Gift
          size={16}
          color={activeTab === 'rewards' ? colors.text : withAlpha(colors.text, 0.45)}
          strokeWidth={2}
        />
        <Animated.Text style={[tabStyles.tabText, rewardsTextStyle]}>
          Rewards & Referrals
        </Animated.Text>
      </Pressable>
    </View>
  );
});

RewardTabSwitcher.displayName = 'RewardTabSwitcher';

const tabStyles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    borderRadius: RADIUS.lg,
    borderWidth: BORDER_WIDTH.thin,
    padding: TAB_TRACK_PADDING,
    position: 'relative',
    overflow: 'hidden',
  },
  indicator: {
    position: 'absolute',
    top: TAB_TRACK_PADDING,
    bottom: TAB_TRACK_PADDING,
    left: TAB_TRACK_PADDING,
    borderRadius: RADIUS.lg - BORDER_WIDTH.thin - TAB_TRACK_PADDING,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingVertical: SPACING.sm,
    minHeight: MIN_TOUCH_TARGET,
    zIndex: 1,
  },
  tabText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
});

// ============================================================================
// SETTING FIELD SUB-COMPONENT
// ============================================================================

interface SettingFieldProps {
  icon: React.ReactNode;
  label: string;
  hint: string;
  value: string;
  onChangeText: (text: string) => void;
  editable?: boolean;
  colors: ReturnType<typeof useTheme>['colors'];
}

function SettingField({ icon, label, hint, value, onChangeText, editable = true, colors }: SettingFieldProps) {
  return (
    <View style={styles.fieldGroup}>
      <View style={styles.fieldHeader}>
        {icon}
        <Text style={[styles.fieldLabel, { color: colors.text }]}>{label}</Text>
      </View>
      <Text style={[styles.fieldHint, { color: colors.textMuted }]}>{hint}</Text>
      <TextInput
        style={[styles.input, {
          color: colors.text,
          backgroundColor: withAlpha(colors.text, 0.04),
          borderColor: withAlpha(colors.border, 0.3),
        }]}
        value={value}
        onChangeText={onChangeText}
        editable={editable}
        keyboardType="number-pad"
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityState={{ disabled: !editable }}
      />
    </View>
  );
}

// ============================================================================
// STYLES
// ============================================================================

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    flexShrink: 1,
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
    ...SHADOWS.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.base,
    borderBottomWidth: BORDER_WIDTH.thin,
    gap: SPACING.sm,
  },
  iconBg: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.base,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xl,
  },
  subtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginTop: 2,
  },
  closeBtn: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabSwitcherContainer: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.base,
  },
  body: {
    flexShrink: 1,
    flexGrow: 0,
  },
  bodyContent: {
    padding: SPACING.lg,
    gap: SPACING.lg,
  },
  fieldGroup: {
    gap: SPACING.xs,
  },
  fieldHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  fieldLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  fieldHint: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginLeft: SPACING.sm + 18, // align with label text
  },
  input: {
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.base,
    paddingHorizontal: SPACING.base,
    paddingVertical: SPACING.sm + 2,
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.lg,
    minHeight: COMPONENT_SIZE.touchTarget,
  },
  rateRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: SPACING.sm,
  },
  rateInput: {
    flex: 1,
    gap: SPACING.xxs,
  },
  rateLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  rateSeparator: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
    paddingBottom: SPACING.sm + 4,
  },
  previewText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginTop: SPACING.xs,
  },
  previewCard: {
    padding: SPACING.md,
    borderRadius: RADIUS.base,
    alignItems: 'center',
  },
  previewCardText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADIUS.base,
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    flex: 1,
  },
  footer: {
    padding: SPACING.lg,
    borderTopWidth: BORDER_WIDTH.thin,
  },
  saveButton: {
    width: '100%',
  },
});
