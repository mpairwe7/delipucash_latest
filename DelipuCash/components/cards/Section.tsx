import React, { memo } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
  Platform,
} from 'react-native';
import { MaterialCommunityIcons, Feather } from '@expo/vector-icons';
import Animated, { FadeInDown } from 'react-native-reanimated';
import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  SHADOWS,
  COMPONENT_SIZE,
  getHitSlop,
} from '@/utils/theme';
import { triggerHaptic } from '@/utils/quiz-utils';
import { FONT_SCALE, useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { useReducedMotion } from '@/utils/accessibility';

export interface SectionProps {
  title: string;
  children: React.ReactNode;
  icon?: keyof typeof MaterialCommunityIcons.glyphMap;
  seeAllAction?: () => void;
  actionText?: string;
  style?: StyleProp<ViewStyle>;
  transparent?: boolean;
  delay?: number;
  testID?: string;
}

export function Section({
  title,
  children,
  icon,
  seeAllAction,
  actionText = 'See All',
  style,
  transparent = false,
  delay = 0,
  testID,
}: SectionProps): React.ReactElement {
  const { colors } = useTheme();
  const { isTablet, responsiveValue } = useResponsiveLayout();
  const reduceMotion = useReducedMotion();

  const containerStyle = transparent
    ? [styles.containerTransparent, { marginHorizontal: isTablet ? 8 : 0 }]
    : [
        styles.container,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          marginHorizontal: isTablet ? 8 : 0,
        },
      ];

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeInDown.delay(delay).duration(400)}
      style={[containerStyle, style]}
      testID={testID}
    >
      <View style={styles.header}>
        <View style={styles.titleContainer}>
          {icon ? (
            <View
              style={[
                styles.iconWrapper,
                { backgroundColor: colors.primarySubtle },
              ]}
            >
              <MaterialCommunityIcons
                name={icon}
                size={responsiveValue(18, 20, 22)}
                color={colors.primaryAccent}
              />
            </View>
          ) : null}
          <Text
            accessibilityRole="header"
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.heading}
            style={[
              styles.title,
              {
                color: colors.text,
                fontSize: responsiveValue(15, 16, 18),
              },
            ]}
          >
            {title}
          </Text>
        </View>
        {seeAllAction ? (
          <Pressable
            onPress={() => {
              triggerHaptic('light');
              seeAllAction();
            }}
            style={styles.seeAllButton}
            accessibilityRole="button"
            accessibilityLabel={`${actionText} ${title}`}
            accessibilityHint={`Tap to see all ${title.toLowerCase()}`}
            hitSlop={getHitSlop(64, 32, COMPONENT_SIZE.touchTarget)}
          >
            <Text
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.button}
              style={[
                styles.seeAllText,
                {
                  color: colors.primaryAccent,
                  fontSize: responsiveValue(12, 13, 14),
                },
              ]}
            >
              {actionText}
            </Text>
            <Feather
              name="chevron-right"
              size={responsiveValue(14, 16, 18)}
              color={colors.primaryAccent}
            />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.content}>{children}</View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: RADIUS.xl,
    padding: SPACING.base,
    marginBottom: SPACING.lg,
    borderWidth: 1,
    ...SHADOWS.sm,
  },
  containerTransparent: {
    marginBottom: SPACING.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.md,
  },
  titleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  iconWrapper: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.md,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.sm,
  },
  title: {
    fontFamily: Platform.OS === 'ios' ? 'System' : TYPOGRAPHY.fontFamily.bold,
    fontWeight: '700',
  },
  seeAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.xs,
    paddingLeft: SPACING.sm,
  },
  seeAllText: {
    fontFamily: Platform.OS === 'ios' ? 'System' : TYPOGRAPHY.fontFamily.medium,
    fontWeight: '500',
    marginRight: 2,
  },
  content: {},
});

export default memo(Section);
