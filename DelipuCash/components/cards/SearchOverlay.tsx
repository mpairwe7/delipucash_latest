import React, { useCallback, useEffect, useRef, memo } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Keyboard,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  cancelAnimation,
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, X, Clock, TrendingUp, ArrowUpLeft, Search } from 'lucide-react-native';
import * as Haptics from '@/utils/haptics';
import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  COMPONENT_SIZE,
  getHitSlop,
  withAlpha,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';
import { FONT_SCALE, useResponsiveLayout } from '@/hooks/useResponsiveLayout';

// ============================================================================
// TYPES
// ============================================================================

export interface SearchOverlayProps {
  visible: boolean;
  onClose: () => void;
  query: string;
  onChangeQuery: (query: string) => void;
  onSubmit: (query: string) => void;
  recentSearches: string[];
  onRemoveFromHistory: (term: string) => void;
  onClearHistory: () => void;
  suggestions?: string[];
  placeholder?: string;
  searchContext?: string;
  trendingSearches?: string[];
  /** Live match count for the current query (null/undefined hides the line).
   *  Lets screens surface "N results" WHILE typing instead of only after
   *  submitting the search. */
  resultsCount?: number | null;
}

// ============================================================================
// SEARCH ITEM
// ============================================================================

interface SearchItemProps {
  item: string;
  onPress: (item: string) => void;
  onRemove?: (item: string) => void;
  onFill?: (item: string) => void;
  icon: React.ReactNode;
  showRemove?: boolean;
}

const SearchItem = memo(({ item, onPress, onRemove, onFill, icon, showRemove }: SearchItemProps) => {
  const { colors } = useTheme();

  return (
    <Pressable
      style={({ pressed }) => [
        styles.searchItem,
        pressed && { backgroundColor: withAlpha(colors.text, 0.05) },
      ]}
      onPress={() => onPress(item)}
      accessibilityRole="button"
      accessibilityLabel={`Search for ${item}`}
    >
      <View style={styles.searchItemLeft}>
        {icon}
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.body}
          style={[styles.searchItemText, { color: colors.text }]}
          numberOfLines={1}
        >
          {item}
        </Text>
      </View>

      <View style={styles.searchItemRight}>
        {showRemove && onRemove && (
          <Pressable
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              onRemove(item);
            }}
            hitSlop={getHitSlop(36, 36, 48)}
            style={styles.itemAction}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${item} from history`}
          >
            <X size={16} color={colors.textMuted} strokeWidth={1.5} />
          </Pressable>
        )}
        {onFill && (
          <Pressable
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              onFill(item);
            }}
            hitSlop={getHitSlop(36, 36, 48)}
            style={styles.itemAction}
            accessibilityRole="button"
            accessibilityLabel={`Fill search with ${item}`}
          >
            <ArrowUpLeft size={18} color={colors.textMuted} strokeWidth={1.5} />
          </Pressable>
        )}
      </View>
    </Pressable>
  );
});

SearchItem.displayName = 'SearchItem';

// ============================================================================
// SEARCH OVERLAY
// ============================================================================

function SearchOverlayComponent({
  visible,
  onClose,
  query,
  onChangeQuery,
  onSubmit,
  recentSearches,
  onRemoveFromHistory,
  onClearHistory,
  suggestions = [],
  placeholder = 'Search...',
  searchContext = 'content',
  trendingSearches = [],
  resultsCount = null,
}: SearchOverlayProps): React.ReactElement | null {
  const { colors } = useTheme();
  const { width: screenWidth } = useWindowDimensions();
  const { isTablet, modalMaxWidth } = useResponsiveLayout();
  const reduceMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const inputRef = useRef<TextInput>(null);

  const translateX = useSharedValue(visible ? 0 : screenWidth);
  const opacity = useSharedValue(visible ? 1 : 0);
  const prevVisibleRef = useRef(false);
  const reduceMotionRef = useRef(reduceMotion);

  useEffect(() => {
    reduceMotionRef.current = reduceMotion;
  }, [reduceMotion]);

  useEffect(() => {
    if (visible) {
      if (reduceMotion) {
        translateX.value = 0;
        opacity.value = 1;
      } else {
        translateX.value = withTiming(0, {
          duration: 250,
          easing: Easing.out(Easing.cubic),
        });
        opacity.value = withTiming(1, { duration: 200 });
      }
    } else {
      cancelAnimation(translateX);
      cancelAnimation(opacity);
      translateX.value = screenWidth;
      opacity.value = 0;
    }

    return () => {
      cancelAnimation(translateX);
      cancelAnimation(opacity);
    };
  }, [visible, screenWidth, reduceMotion, translateX, opacity]);

  useEffect(() => {
    const wasVisible = prevVisibleRef.current;
    prevVisibleRef.current = visible;
    if (!visible || wasVisible) return;

    const focusTimer = setTimeout(
      () => inputRef.current?.focus(),
      reduceMotionRef.current ? 50 : 280,
    );
    return () => clearTimeout(focusTimer);
  }, [visible]);

  // Animated styles
  const overlayStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
    opacity: opacity.value,
  }));

  // ──────────────────────────────────────────────────────────────
  // HANDLERS
  // ──────────────────────────────────────────────────────────────

  const handleClose = useCallback(() => {
    Keyboard.dismiss();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onClose();
  }, [onClose]);

  const handleSubmit = useCallback(() => {
    if (query.trim().length > 0) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      Keyboard.dismiss();
      onSubmit(query.trim());
      onClose();
    }
  }, [query, onSubmit, onClose]);

  const handleSelectItem = useCallback((item: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onChangeQuery(item);
    onSubmit(item);
    onClose();
  }, [onChangeQuery, onSubmit, onClose]);

  /** YouTube behavior: fills input with term but does NOT submit */
  const handleFillInput = useCallback((item: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onChangeQuery(item);
    inputRef.current?.focus();
  }, [onChangeQuery]);

  const handleClear = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onChangeQuery('');
    inputRef.current?.focus();
  }, [onChangeQuery]);

  // ──────────────────────────────────────────────────────────────
  // DERIVED STATE
  // ──────────────────────────────────────────────────────────────

  const showSuggestions = query.length > 0 && suggestions.length > 0;
  const showRecent = query.length === 0 && recentSearches.length > 0;
  const showTrending = query.length === 0 && trendingSearches.length > 0;

  const pillBg = colors.surfaceSubtle;
  const tabletConstraint = isTablet
    ? { maxWidth: modalMaxWidth, alignSelf: 'center' as const, width: '100%' as const }
    : undefined;

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      animationType="none"
      transparent
      onRequestClose={handleClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <KeyboardAvoidingView
        style={styles.modalContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Animated.View
          style={[
            styles.overlay,
            { backgroundColor: colors.background },
            overlayStyle,
          ]}
        >
          <View style={[styles.header, tabletConstraint, { paddingTop: insets.top + SPACING.sm }]}>
            <Pressable
              onPress={handleClose}
              style={styles.backButton}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              hitSlop={8}
            >
              <ArrowLeft size={24} color={colors.text} strokeWidth={2} />
            </Pressable>

            <View style={[styles.searchPill, { backgroundColor: pillBg }]}>
              <TextInput
                ref={inputRef}
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.body}
                style={[styles.searchInput, { color: colors.text }]}
                placeholder={placeholder}
                placeholderTextColor={colors.textMuted}
                value={query}
                onChangeText={onChangeQuery}
                onSubmitEditing={handleSubmit}
                returnKeyType="search"
                autoCapitalize="none"
                autoCorrect={false}
                selectionColor={colors.primary}
                accessibilityLabel={placeholder}
              />
              {query.length > 0 && (
                <Pressable
                  onPress={handleClear}
                  hitSlop={getHitSlop(18, 18, 48)}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                >
                  <X size={18} color={colors.textSecondary} strokeWidth={2} />
                </Pressable>
              )}
            </View>

            {/* Search icon hint (visible when no query typed) */}
            {query.length === 0 && (
              <Pressable
                onPress={() => inputRef.current?.focus()}
                style={[styles.searchHintButton, { backgroundColor: pillBg }]}
                accessibilityLabel="Focus search input"
                accessibilityRole="button"
              >
                <Search size={20} color={colors.textMuted} strokeWidth={1.5} />
              </Pressable>
            )}
          </View>

          {query.trim().length > 0 && resultsCount != null && (
            <Text
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.label}
              style={[styles.liveCount, tabletConstraint, { color: colors.textMuted }]}
              accessibilityLiveRegion="polite"
            >
              {resultsCount === 0
                ? 'No matches yet'
                : `${resultsCount} result${resultsCount === 1 ? '' : 's'}`}
            </Text>
          )}

          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.scrollContent, tabletConstraint]}
          >
            {/* Suggestions */}
            {showSuggestions && (
              <View style={styles.section}>
                {suggestions.map((item) => (
                  <SearchItem
                    key={`suggestion-${item}`}
                    item={item}
                    onPress={handleSelectItem}
                    onFill={handleFillInput}
                    icon={<Search size={18} color={colors.textMuted} strokeWidth={1.5} />}
                  />
                ))}
              </View>
            )}

            {/* Recent Searches */}
            {showRecent && (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.sectionTitle, { color: colors.textMuted }]}>
                    Recent searches
                  </Text>
                  <Pressable
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                      onClearHistory();
                    }}
                    hitSlop={getHitSlop(56, 20, 48)}
                    accessibilityRole="button"
                    accessibilityLabel="Clear all recent searches"
                  >
                    <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.button} style={[styles.clearAllText, { color: colors.primaryAccent }]}>
                      Clear all
                    </Text>
                  </Pressable>
                </View>
                {recentSearches.map((item) => (
                  <SearchItem
                    key={`recent-${item}`}
                    item={item}
                    onPress={handleSelectItem}
                    onRemove={onRemoveFromHistory}
                    onFill={handleFillInput}
                    icon={<Clock size={18} color={colors.textMuted} strokeWidth={1.5} />}
                    showRemove
                  />
                ))}
              </View>
            )}

            {/* Trending Searches */}
            {showTrending && (
              <View style={styles.section}>
                <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.sectionTitle, { color: colors.textMuted }, styles.sectionTitlePadded]}>
                  Trending searches
                </Text>
                {trendingSearches.map((item) => (
                  <SearchItem
                    key={`trending-${item}`}
                    item={item}
                    onPress={handleSelectItem}
                    onFill={handleFillInput}
                    icon={<TrendingUp size={18} color={colors.warning} strokeWidth={1.5} />}
                  />
                ))}
              </View>
            )}

            {/* Empty State */}
            {!showSuggestions && !showRecent && !showTrending && query.length === 0 && (
              <View style={styles.emptyState}>
                <Search size={36} color={withAlpha(colors.text, 0.2)} strokeWidth={1} />
                <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.heading} style={[styles.emptyTitle, { color: colors.text }]}>
                  Search {searchContext.toLowerCase()}
                </Text>
                <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.emptySubtitle, { color: colors.textMuted }]}>
                  Find {searchContext.toLowerCase()}, topics, and more
                </Text>
              </View>
            )}

            {/* No Results for typed query */}
            {query.length > 0 && suggestions.length === 0 && (
              <View style={styles.emptyState}>
                <Search size={36} color={withAlpha(colors.text, 0.2)} strokeWidth={1} />
                <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.heading} style={[styles.emptyTitle, { color: colors.text }]}>
                  No suggestions found
                </Text>
                <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.emptySubtitle, { color: colors.textMuted }]}>
                  Press search to find results for {'\u201C'}{query}{'\u201D'}
                </Text>
              </View>
            )}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ============================================================================
// STYLES
// ============================================================================

const styles = StyleSheet.create({
  modalContainer: {
    flex: 1,
  },
  liveCount: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.sm,
  },
  overlay: {
    flex: 1,
  },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    paddingBottom: SPACING.sm,
    gap: SPACING.sm,
  },
  backButton: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.base,
    gap: SPACING.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: TYPOGRAPHY.fontSize.base,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    paddingVertical: 0,
  },
  searchHintButton: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    borderRadius: COMPONENT_SIZE.touchTarget / 2,
    justifyContent: 'center',
    alignItems: 'center',
  },

  // Content
  scrollContent: {
    flexGrow: 1,
  },

  // Sections
  section: {
    paddingTop: SPACING.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.base,
    paddingBottom: SPACING.xs,
  },
  sectionTitle: {
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontFamily: TYPOGRAPHY.fontFamily.medium,
  },
  sectionTitlePadded: {
    paddingHorizontal: SPACING.base,
    paddingBottom: SPACING.xs,
  },
  clearAllText: {
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontFamily: TYPOGRAPHY.fontFamily.medium,
  },

  // Search Items
  searchItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.base,
    paddingVertical: SPACING.md,
    minHeight: 48,
  },
  searchItemLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  searchItemText: {
    flex: 1,
    fontSize: TYPOGRAPHY.fontSize.base,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
  },
  searchItemRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginLeft: SPACING.sm,
  },
  itemAction: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },

  // Empty States
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING['3xl'],
  },
  emptyTitle: {
    fontSize: TYPOGRAPHY.fontSize.lg,
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    marginTop: SPACING.md,
  },
  emptySubtitle: {
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    textAlign: 'center',
    marginTop: SPACING.xs,
  },
});

export const SearchOverlay = memo(SearchOverlayComponent);
SearchOverlay.displayName = 'SearchOverlay';

export default SearchOverlay;
