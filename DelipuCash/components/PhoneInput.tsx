import React, { useState, useCallback, memo } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ListRenderItemInfo,
  type ViewStyle,
} from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronDown, Search, X } from 'lucide-react-native';
import {
  ANIMATION,
  BORDER_WIDTH,
  COMPONENT_SIZE,
  ICON_SIZE,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';
import { FONT_SCALE, useResponsiveLayout } from '@/hooks/useResponsiveLayout';

export interface CountryCode {
  code: string;
  country: string;
  flag: string;
}

export interface PhoneInputProps {
  label?: string;
  value?: string;
  onChangeText?: (text: string) => void;
  onBlur?: () => void;
  error?: string | null;
  touched?: boolean;
  placeholder?: string;
  style?: ViewStyle;
  defaultCountryCode?: string;
  testID?: string;
}

export const COUNTRY_CODES: readonly CountryCode[] = [
  { code: '+256', country: 'Uganda', flag: '🇺🇬' },
  { code: '+254', country: 'Kenya', flag: '🇰🇪' },
  { code: '+255', country: 'Tanzania', flag: '🇹🇿' },
  { code: '+250', country: 'Rwanda', flag: '🇷🇼' },
  { code: '+243', country: 'DR Congo', flag: '🇨🇩' },
  { code: '+251', country: 'Ethiopia', flag: '🇪🇹' },
  { code: '+234', country: 'Nigeria', flag: '🇳🇬' },
  { code: '+233', country: 'Ghana', flag: '🇬🇭' },
  { code: '+27', country: 'South Africa', flag: '🇿🇦' },
  { code: '+1', country: 'USA', flag: '🇺🇸' },
  { code: '+44', country: 'UK', flag: '🇬🇧' },
  { code: '+91', country: 'India', flag: '🇮🇳' },
  { code: '+86', country: 'China', flag: '🇨🇳' },
  { code: '+971', country: 'UAE', flag: '🇦🇪' },
] as const;

export const PhoneInput = memo<PhoneInputProps>(({
  label,
  value,
  onChangeText,
  onBlur,
  error,
  touched = false,
  placeholder = 'Phone number',
  style,
  defaultCountryCode = '+256',
  testID,
}) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const { isTablet, modalMaxWidth } = useResponsiveLayout();
  const [showPicker, setShowPicker] = useState(false);
  const [selectedCountry, setSelectedCountry] = useState<CountryCode>(
    () => COUNTRY_CODES.find((c) => c.code === defaultCountryCode) || COUNTRY_CODES[0],
  );
  const [searchQuery, setSearchQuery] = useState('');
  const focusProgress = useSharedValue(0);

  const hasError = Boolean(error && touched);

  const handleFocus = useCallback(() => {
    focusProgress.value = reduceMotion
      ? 1
      : withTiming(1, { duration: ANIMATION.duration.normal });
  }, [focusProgress, reduceMotion]);

  const handleBlur = useCallback(() => {
    focusProgress.value = reduceMotion
      ? 0
      : withTiming(0, { duration: ANIMATION.duration.normal });
    onBlur?.();
  }, [focusProgress, reduceMotion, onBlur]);

  const handleCountrySelect = useCallback(
    (country: CountryCode) => {
      setSelectedCountry(country);
      setShowPicker(false);
      setSearchQuery('');
      const phoneWithoutCode = value?.replace(/^\+\d+\s*/, '') || '';
      onChangeText?.(`${country.code} ${phoneWithoutCode}`);
    },
    [value, onChangeText],
  );

  const handlePhoneChange = useCallback(
    (text: string) => {
      const cleanNumber = text.replace(/^0+/, '');
      onChangeText?.(`${selectedCountry.code} ${cleanNumber}`);
    },
    [selectedCountry.code, onChangeText],
  );

  const openPicker = useCallback(() => setShowPicker(true), []);
  const closePicker = useCallback(() => {
    setShowPicker(false);
    setSearchQuery('');
  }, []);

  const filteredCountries = COUNTRY_CODES.filter(
    (c) =>
      c.country.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.code.includes(searchQuery),
  );

  const animatedBorderStyle = useAnimatedStyle(() => ({
    borderColor: interpolateColor(
      focusProgress.value,
      [0, 1],
      [
        hasError ? colors.error : colors.borderStrong,
        hasError ? colors.error : colors.borderFocus,
      ],
    ),
  }));

  const displayNumber = value?.replace(/^\+\d+\s*/, '') || '';

  const renderCountryItem = useCallback(
    ({ item }: ListRenderItemInfo<CountryCode>) => {
      const isSelected = selectedCountry.code === item.code;
      return (
        <Pressable
          onPress={() => handleCountrySelect(item)}
          style={({ pressed }) => [
            styles.countryItem,
            {
              backgroundColor: isSelected
                ? colors.primarySubtle
                : pressed
                  ? colors.elevated
                  : 'transparent',
            },
          ]}
          accessibilityLabel={`${item.country} ${item.code}`}
          accessibilityRole="button"
          accessibilityState={{ selected: isSelected }}
        >
          <Text style={styles.countryFlag}>{item.flag}</Text>
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.body}
            style={[styles.countryName, { color: colors.text }]}
          >
            {item.country}
          </Text>
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.label}
            style={[styles.countryCode, { color: colors.textSecondary }]}
          >
            {item.code}
          </Text>
        </Pressable>
      );
    },
    [selectedCountry.code, colors, handleCountrySelect],
  );

  const keyExtractor = useCallback((item: CountryCode) => item.code, []);

  return (
    <View style={[styles.container, style]} testID={testID}>
      {label ? (
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.label}
          style={[styles.label, { color: colors.text }]}
        >
          {label}
        </Text>
      ) : null}

      <Animated.View
        style={[
          styles.inputContainer,
          { backgroundColor: colors.card },
          animatedBorderStyle,
        ]}
      >
        <Pressable
          onPress={openPicker}
          style={({ pressed }) => [
            styles.countrySelector,
            {
              borderRightColor: colors.border,
              backgroundColor: colors.elevated,
              opacity: pressed ? 0.75 : 1,
            },
          ]}
          accessibilityLabel={`Selected country: ${selectedCountry.country} ${selectedCountry.code}`}
          accessibilityHint="Double tap to change country"
          accessibilityRole="button"
        >
          <Text style={styles.selectedFlag}>{selectedCountry.flag}</Text>
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.label}
            style={[styles.selectedCode, { color: colors.text }]}
          >
            {selectedCountry.code}
          </Text>
          <ChevronDown size={ICON_SIZE.md} color={colors.textMuted} />
        </Pressable>

        <TextInput
          value={displayNumber}
          onChangeText={handlePhoneChange}
          onFocus={handleFocus}
          onBlur={handleBlur}
          placeholder={placeholder}
          placeholderTextColor={colors.textMuted}
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.body}
          style={[styles.phoneInput, { color: colors.text }]}
          accessibilityLabel={label || 'Phone number'}
        />
      </Animated.View>

      {hasError ? (
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.body}
          accessibilityLiveRegion="polite"
          style={[styles.errorText, { color: colors.error }]}
        >
          {error}
        </Text>
      ) : null}

      <Modal
        visible={showPicker}
        animationType={reduceMotion ? 'none' : 'slide'}
        transparent
        onRequestClose={closePicker}
      >
        <View style={[styles.modalOverlay, { backgroundColor: colors.backdrop }]}>
          <View
            style={[
              styles.modalContent,
              isTablet && { maxWidth: modalMaxWidth, alignSelf: 'center', width: '100%' },
              {
                backgroundColor: colors.background,
                paddingBottom: Math.max(insets.bottom, SPACING.lg),
              },
            ]}
          >
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.heading}
                accessibilityRole="header"
                style={[styles.modalTitle, { color: colors.text }]}
              >
                Select Country
              </Text>
              <Pressable
                onPress={closePicker}
                style={styles.closeButton}
                accessibilityLabel="Close country picker"
                accessibilityRole="button"
              >
                <X size={ICON_SIZE.xl} color={colors.text} />
              </Pressable>
            </View>

            <View
              style={[
                styles.searchContainer,
                { backgroundColor: colors.card, borderColor: colors.borderStrong },
              ]}
            >
              <Search size={ICON_SIZE.lg} color={colors.textMuted} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search country..."
                placeholderTextColor={colors.textMuted}
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.body}
                style={[styles.searchInput, { color: colors.text }]}
                accessibilityLabel="Search country"
              />
            </View>

            <FlatList
              data={filteredCountries}
              keyExtractor={keyExtractor}
              renderItem={renderCountryItem}
              initialNumToRender={10}
              maxToRenderPerBatch={10}
              windowSize={5}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
});

PhoneInput.displayName = 'PhoneInput';

const styles = StyleSheet.create({
  container: {
    marginBottom: SPACING.base,
  },
  label: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
    marginBottom: SPACING.sm,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADIUS.base,
    borderWidth: BORDER_WIDTH.base,
    minHeight: COMPONENT_SIZE.input.medium,
    overflow: 'hidden',
  },
  countrySelector: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: COMPONENT_SIZE.input.medium,
    paddingHorizontal: SPACING.md,
    borderRightWidth: BORDER_WIDTH.thin,
    gap: SPACING.xs,
  },
  selectedFlag: {
    fontSize: TYPOGRAPHY.fontSize['2xl'],
  },
  selectedCode: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
    fontVariant: ['tabular-nums'],
  },
  phoneInput: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.lg,
    paddingHorizontal: SPACING.base,
    paddingVertical: SPACING.md,
    fontVariant: ['tabular-nums'],
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginTop: SPACING.xs + 2,
    marginLeft: SPACING.xs,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalContent: {
    borderTopLeftRadius: RADIUS['2xl'],
    borderTopRightRadius: RADIUS['2xl'],
    maxHeight: '75%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderBottomWidth: BORDER_WIDTH.thin,
  },
  modalTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xl,
  },
  closeButton: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.full,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    margin: SPACING.base,
    borderRadius: RADIUS.base,
    borderWidth: BORDER_WIDTH.thin,
    paddingHorizontal: SPACING.base,
    minHeight: COMPONENT_SIZE.input.small,
  },
  searchInput: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.lg,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.md,
  },
  countryItem: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
  },
  countryFlag: {
    fontSize: TYPOGRAPHY.fontSize['3xl'],
    marginRight: SPACING.md,
  },
  countryName: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.lg,
  },
  countryCode: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
    fontVariant: ['tabular-nums'],
  },
});

export default PhoneInput;
