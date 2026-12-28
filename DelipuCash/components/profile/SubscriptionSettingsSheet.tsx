/**
 * SubscriptionSettingsSheet — Admin bottom sheet for configuring subscription plan prices
 *
 * Allows ADMIN users to update UGX prices for all 15 subscription
 * plans (8 survey + 7 video). Follows the RewardSettingsSheet pattern.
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
  CreditCard,
  AlertCircle,
  ClipboardList,
  Video,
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
  useSubscriptionPriceConfig,
  useUpdateSubscriptionPriceConfig,
  SUBSCRIPTION_PRICE_BOUNDS,
  type SubscriptionPriceConfig,
} from '@/services/configHooks';

// ============================================================================
// TYPES
// ============================================================================

type PricingTab = 'survey' | 'video';

export interface SubscriptionSettingsSheetProps {
  visible: boolean;
  onClose: () => void;
}

// ============================================================================
// FIELD DEFINITIONS
// ============================================================================

interface PriceField {
  key: keyof SubscriptionPriceConfig;
  label: string;
}

const SURVEY_FIELDS: PriceField[] = [
  { key: 'subSurveyOncePrice', label: 'Single Access' },
  { key: 'subSurveyDailyPrice', label: 'Daily' },
  { key: 'subSurveyWeeklyPrice', label: 'Weekly' },
  { key: 'subSurveyMonthlyPrice', label: 'Monthly' },
  { key: 'subSurveyQuarterlyPrice', label: 'Quarterly' },
  { key: 'subSurveyHalfYearlyPrice', label: 'Half Yearly' },
  { key: 'subSurveyYearlyPrice', label: 'Yearly' },
  { key: 'subSurveyLifetimePrice', label: 'Lifetime' },
];

const VIDEO_FIELDS: PriceField[] = [
  { key: 'subVideoDailyPrice', label: 'Daily' },
  { key: 'subVideoWeeklyPrice', label: 'Weekly' },
  { key: 'subVideoMonthlyPrice', label: 'Monthly' },
  { key: 'subVideoQuarterlyPrice', label: 'Quarterly' },
  { key: 'subVideoHalfYearlyPrice', label: 'Half Yearly' },
  { key: 'subVideoYearlyPrice', label: 'Yearly' },
  { key: 'subVideoLifetimePrice', label: 'Lifetime' },
];

const ALL_FIELDS = [...SURVEY_FIELDS, ...VIDEO_FIELDS];

// ============================================================================
// COMPONENT
// ============================================================================

export function SubscriptionSettingsSheet({ visible, onClose }: SubscriptionSettingsSheetProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const { colors, isDark } = useTheme();
  const { isTablet, sheetMaxWidth } = useResponsiveLayout();
  const sheetMaxHeight = Math.round(Math.min(windowHeight * 0.88, windowHeight - insets.top - SPACING.xl));
  const { data: config, isLoading, isPlaceholderData } = useSubscriptionPriceConfig();
  const updateConfig = useUpdateSubscriptionPriceConfig();
  const isSavingRef = useRef(false);
  const wasVisibleRef = useRef(false);
  const dirtyFieldsRef = useRef<Set<keyof SubscriptionPriceConfig>>(new Set());

  // Local form state — keyed by field name
  const [values, setValues] = useState<Record<string, string>>({});
  const [dirtyFields, setDirtyFields] = useState<Set<keyof SubscriptionPriceConfig>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<PricingTab>('survey');

  const updateField = useCallback((key: string, text: string) => {
    const typedKey = key as keyof SubscriptionPriceConfig;
    if (!dirtyFieldsRef.current.has(typedKey)) {
      dirtyFieldsRef.current.add(typedKey);
      setDirtyFields(new Set(dirtyFieldsRef.current));
    }
    setValues(prev => ({ ...prev, [key]: text }));
  }, []);

  const changedFields = useMemo(() => {
    const diff: Partial<SubscriptionPriceConfig> = {};
    if (!config) return diff;
    for (const key of dirtyFields) {
      const raw = (values[key] ?? '').trim();
      if (raw !== String(config[key])) {
        diff[key] = raw === '' ? Number.NaN : Number(raw);
      }
    }
    return diff;
  }, [config, dirtyFields, values]);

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
      const initial: Record<string, string> = {};
      for (const { key } of ALL_FIELDS) {
        initial[key] = String(config[key]);
      }
      setValues(initial);
      setError(null);
      return;
    }
    setValues(prev => {
      let changed = false;
      const next = { ...prev };
      for (const { key } of ALL_FIELDS) {
        if (!dirtyFieldsRef.current.has(key)) {
          const nextVal = String(config[key]);
          if (next[key] !== nextVal) {
            next[key] = nextVal;
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
  }, [visible, config]);

  const validateChangedFields = useCallback((): boolean => {
    const validateGroup = (fields: PriceField[], tab: PricingTab): boolean => {
      for (const { key, label } of fields) {
        if (!(key in changedFields)) continue;
        const raw = (values[key] ?? '').trim();
        const v = Number(raw);
        if (
          !/^\d+$/.test(raw) ||
          !Number.isSafeInteger(v) ||
          v < SUBSCRIPTION_PRICE_BOUNDS.min ||
          v > SUBSCRIPTION_PRICE_BOUNDS.max
        ) {
          setActiveTab(tab);
          setError(
            `${label} must be an integer between ${SUBSCRIPTION_PRICE_BOUNDS.min.toLocaleString()} and ${SUBSCRIPTION_PRICE_BOUNDS.max.toLocaleString()} UGX.`
          );
          return false;
        }
      }
      return true;
    };

    if (!validateGroup(SURVEY_FIELDS, 'survey')) return false;
    if (!validateGroup(VIDEO_FIELDS, 'video')) return false;
    setError(null);
    return true;
  }, [changedFields, values]);

  const handleTabChange = useCallback((tab: PricingTab) => {
    setActiveTab(tab);
    setError(null);
  }, []);

  const handleSave = useCallback(async () => {
    if (isSavingRef.current || updateConfig.isPending || !hasChanges) return;
    if (!validateChangedFields()) return;

    isSavingRef.current = true;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    try {
      await updateConfig.mutateAsync(changedFields);

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      AccessibilityInfo.announceForAccessibility('Subscription pricing saved successfully');
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to save settings.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      isSavingRef.current = false;
    }
  }, [hasChanges, validateChangedFields, changedFields, updateConfig, onClose]);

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
            <View style={[styles.iconBg, { backgroundColor: withAlpha('#2196F3', 0.12) }]}>
              <CreditCard size={22} color="#2196F3" />
            </View>
            <View style={styles.headerText}>
              <Text style={[styles.title, { color: colors.text }]}>Subscription Pricing</Text>
              <Text style={[styles.subtitle, { color: colors.textMuted }]}>
                Configure plan prices in UGX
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
            <PricingTabSwitcher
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
            {(activeTab === 'survey' ? SURVEY_FIELDS : VIDEO_FIELDS).map(({ key, label }) => (
              <PriceFieldRow
                key={key}
                fieldKey={key}
                label={label}
                value={values[key] || ''}
                onChangeText={updateField}
                editable={!updateConfig.isPending}
                colors={colors}
              />
            ))}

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
// PRICING TAB SWITCHER SUB-COMPONENT
// ============================================================================

const TAB_SPRING_CONFIG = { damping: 20, stiffness: 300 };
const MIN_TOUCH_TARGET = 48;
const TAB_TRACK_PADDING = 3;

interface PricingTabSwitcherProps {
  activeTab: PricingTab;
  onTabChange: (tab: PricingTab) => void;
  colors: ReturnType<typeof useTheme>['colors'];
  isDark: boolean;
}

const PricingTabSwitcher = React.memo<PricingTabSwitcherProps>(({
  activeTab,
  onTabChange,
  colors,
  isDark,
}) => {
  const reduceMotion = useReducedMotion();
  const indicatorPos = useSharedValue(activeTab === 'video' ? 1 : 0);
  const tabWidth = useSharedValue(0);

  useEffect(() => {
    const target = activeTab === 'video' ? 1 : 0;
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

  const handleTabPress = useCallback((tab: PricingTab) => {
    if (tab === activeTab) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    AccessibilityInfo.announceForAccessibility(
      tab === 'survey' ? 'Showing survey plan prices' : 'Showing video plan prices'
    );
    onTabChange(tab);
  }, [activeTab, onTabChange]);

  const indicatorStyle = useAnimatedStyle(() => ({
    width: tabWidth.value > 0 ? tabWidth.value : '50%',
    opacity: tabWidth.value > 0 ? 1 : 0,
    transform: [{ translateX: indicatorPos.value * tabWidth.value }],
  }));

  const surveyTextStyle = useAnimatedStyle(() => ({
    color: interpolateColor(
      indicatorPos.value,
      [0, 1],
      [colors.text, colors.textSecondary]
    ),
  }));

  const videoTextStyle = useAnimatedStyle(() => ({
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
      accessibilityLabel="Pricing category tabs"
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
        onPress={() => handleTabPress('survey')}
        accessibilityRole="tab"
        accessibilityState={{ selected: activeTab === 'survey' }}
        accessibilityLabel="Survey Plans"
        accessibilityHint="Show survey subscription plan prices"
      >
        <ClipboardList
          size={16}
          color={activeTab === 'survey' ? colors.text : withAlpha(colors.text, 0.45)}
          strokeWidth={2}
        />
        <Animated.Text style={[tabStyles.tabText, surveyTextStyle]}>
          Survey Plans
        </Animated.Text>
      </Pressable>

      <Pressable
        style={tabStyles.tab}
        onPress={() => handleTabPress('video')}
        accessibilityRole="tab"
        accessibilityState={{ selected: activeTab === 'video' }}
        accessibilityLabel="Video Plans"
        accessibilityHint="Show video subscription plan prices"
      >
        <Video
          size={16}
          color={activeTab === 'video' ? colors.text : withAlpha(colors.text, 0.45)}
          strokeWidth={2}
        />
        <Animated.Text style={[tabStyles.tabText, videoTextStyle]}>
          Video Plans
        </Animated.Text>
      </Pressable>
    </View>
  );
});

PricingTabSwitcher.displayName = 'PricingTabSwitcher';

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
// PRICE FIELD ROW SUB-COMPONENT
// ============================================================================

interface PriceFieldRowProps {
  fieldKey: string;
  label: string;
  value: string;
  onChangeText: (key: string, text: string) => void;
  editable?: boolean;
  colors: ReturnType<typeof useTheme>['colors'];
}

const PriceFieldRow = React.memo(function PriceFieldRow({
  fieldKey,
  label,
  value,
  onChangeText,
  editable = true,
  colors,
}: PriceFieldRowProps) {
  const numValue = Number(value);
  const preview = Number.isInteger(numValue) && numValue > 0
    ? `${numValue.toLocaleString()} UGX`
    : null;

  const handleChange = useCallback((text: string) => {
    onChangeText(fieldKey, text);
  }, [fieldKey, onChangeText]);

  return (
    <View style={styles.fieldGroup}>
      <Text style={[styles.fieldLabel, { color: colors.text }]}>{label}</Text>
      <View style={styles.priceRow}>
        <TextInput
          style={[styles.input, {
            color: colors.text,
            backgroundColor: withAlpha(colors.text, 0.04),
            borderColor: withAlpha(colors.border, 0.3),
          }]}
          value={value}
          onChangeText={handleChange}
          editable={editable}
          keyboardType="number-pad"
          accessibilityLabel={`${label} price`}
          accessibilityHint="Enter price in UGX"
          accessibilityState={{ disabled: !editable }}
        />
        {preview && (
          <Text style={[styles.previewText, { color: colors.success }]}>{preview}</Text>
        )}
      </View>
    </View>
  );
});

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
    gap: SPACING.md,
  },
  fieldGroup: {
    gap: SPACING.xxs,
  },
  fieldLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  input: {
    flex: 1,
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.base,
    paddingHorizontal: SPACING.base,
    paddingVertical: SPACING.sm + 2,
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.lg,
    minHeight: COMPONENT_SIZE.touchTarget,
  },
  previewText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    minWidth: 80,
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
