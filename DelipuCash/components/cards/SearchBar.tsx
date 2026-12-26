import React, { useState, useCallback, memo } from 'react';
import {
  View,
  TextInput,
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
  Keyboard,
} from 'react-native';
import { Search, X, Sliders } from 'lucide-react-native';
import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  COMPONENT_SIZE,
  getHitSlop,
} from '@/utils/theme';
import { triggerHaptic } from '@/utils/quiz-utils';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';

export interface SearchBarProps {
  placeholder?: string;
  value?: string;
  onChangeText?: (text: string) => void;
  onSubmit?: (text: string) => void;
  icon?: React.ReactNode;
  onFilter?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  autoFocus?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

function SearchBarComponent({
  placeholder = 'Search...',
  value = '',
  onChangeText,
  onSubmit,
  icon,
  onFilter,
  onFocus,
  onBlur,
  autoFocus = false,
  style,
  testID,
}: SearchBarProps): React.ReactElement {
  const { colors } = useTheme();
  const [isFocused, setIsFocused] = useState(false);

  const handleFocus = useCallback(() => {
    setIsFocused(true);
    onFocus?.();
  }, [onFocus]);

  const handleBlur = useCallback(() => {
    setIsFocused(false);
    onBlur?.();
  }, [onBlur]);

  const handleClear = useCallback(() => {
    triggerHaptic('light');
    onChangeText?.('');
  }, [onChangeText]);

  const handleSubmit = useCallback(() => {
    Keyboard.dismiss();
    onSubmit?.(value);
  }, [onSubmit, value]);

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.card,
          borderColor: isFocused ? colors.borderFocus : colors.borderStrong,
        },
        style,
      ]}
      testID={testID}
    >
      {icon ? (
        icon
      ) : (
        <Search
          size={20}
          color={isFocused ? colors.primaryAccent : colors.textMuted}
          strokeWidth={1.5}
        />
      )}
      <TextInput
        style={[styles.input, { color: colors.text }]}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        value={value}
        onChangeText={onChangeText}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onSubmitEditing={handleSubmit}
        autoFocus={autoFocus}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        allowFontScaling
        maxFontSizeMultiplier={FONT_SCALE.body}
        accessibilityLabel={placeholder}
      />
      {value.length > 0 ? (
        <Pressable
          onPress={handleClear}
          style={styles.clearButton}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          accessibilityHint="Tap to clear search text"
          hitSlop={getHitSlop(26, 26, COMPONENT_SIZE.touchTarget)}
        >
          <X size={18} color={colors.textMuted} strokeWidth={1.5} />
        </Pressable>
      ) : null}
      {onFilter ? (
        <Pressable
          onPress={() => {
            triggerHaptic('light');
            onFilter();
          }}
          style={[styles.filterButton, { backgroundColor: colors.elevated }]}
          accessibilityRole="button"
          accessibilityLabel="Open filters"
          accessibilityHint="Tap to open search filters"
          hitSlop={getHitSlop(34, 34, COMPONENT_SIZE.touchTarget)}
        >
          <Sliders size={18} color={colors.text} strokeWidth={1.5} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: COMPONENT_SIZE.input.medium,
    borderRadius: RADIUS.lg,
    paddingHorizontal: SPACING.md,
    borderWidth: 1,
    gap: SPACING.sm,
  },
  input: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
    paddingVertical: SPACING.sm,
  },
  clearButton: {
    padding: SPACING.xs,
  },
  filterButton: {
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    marginLeft: SPACING.xs,
  },
});

export const SearchBar = memo(SearchBarComponent);
SearchBar.displayName = 'SearchBar';
export default SearchBar;
