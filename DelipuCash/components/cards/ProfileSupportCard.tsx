import React, { memo, useCallback, useEffect, useMemo } from 'react';
import { StyleSheet, View, Pressable } from 'react-native';
import Animated, {
  FadeInDown,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import {
  HelpCircle,
  ChevronRight,
  MessageCircle,
  Book,
  Headphones,
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import * as Haptics from '@/utils/haptics';

import { ThemedText } from '@/components/themed-text';
import {
  ANIMATION,
  COMPONENT_SIZE,
  ICON_SIZE,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
  withAlpha,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';

interface ProfileSupportCardProps {
  index?: number;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

function ProfileSupportCardComponent({
  index = 0,
}: ProfileSupportCardProps) {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const router = useRouter();
  const scale = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      scale.value = 1;
    }
  }, [reduceMotion, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn = useCallback(() => {
    if (!reduceMotion) {
      scale.value = withSpring(0.98, ANIMATION.spring.snappy);
    }
  }, [scale, reduceMotion]);

  const handlePressOut = useCallback(() => {
    scale.value = reduceMotion ? 1 : withSpring(1, ANIMATION.spring.snappy);
  }, [scale, reduceMotion]);

  const handlePress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push('/help-support' as never);
  }, [router]);

  const features = useMemo(
    () => [
      { icon: HelpCircle, label: 'FAQs', color: colors.info },
      { icon: MessageCircle, label: 'Chat', color: colors.success },
      { icon: Book, label: 'Guides', color: colors.warning },
      { icon: Headphones, label: 'Support', color: colors.primaryAccent },
    ],
    [colors],
  );

  return (
    <Animated.View
      entering={
        reduceMotion
          ? undefined
          : FadeInDown.delay(index * 50).duration(ANIMATION.duration.normal)
      }
    >
      <AnimatedPressable
        style={[
          styles.container,
          { backgroundColor: colors.card, borderColor: colors.border },
          animatedStyle,
        ]}
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        accessibilityRole="button"
        accessibilityLabel="Help and Support. FAQs, tutorials and contact us"
        accessibilityHint="Opens help and support"
      >
        <View style={styles.header}>
          <View
            style={[
              styles.iconContainer,
              { backgroundColor: colors.primarySubtle },
            ]}
          >
            <HelpCircle size={ICON_SIZE.md} color={colors.primaryAccent} />
          </View>
          <View style={styles.headerContent}>
            <ThemedText style={[styles.title, { color: colors.text }]}>
              Help & Support
            </ThemedText>
            <ThemedText style={[styles.subtitle, { color: colors.textSecondary }]}>
              FAQs, tutorials & contact us
            </ThemedText>
          </View>
          <View style={styles.arrow}>
            <ChevronRight size={ICON_SIZE.sm} color={colors.textSecondary} />
          </View>
        </View>

        <View style={[styles.features, { borderTopColor: colors.border }]}>
          {features.map((feature) => {
            const Icon = feature.icon;
            return (
              <View key={feature.label} style={styles.feature}>
                <View
                  style={[
                    styles.featureIconContainer,
                    { backgroundColor: withAlpha(feature.color, 0.12) },
                  ]}
                >
                  <Icon size={ICON_SIZE.sm} color={feature.color} />
                </View>
                <ThemedText
                  style={[styles.featureLabel, { color: colors.textSecondary }]}
                >
                  {feature.label}
                </ThemedText>
              </View>
            );
          })}
        </View>
      </AnimatedPressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    marginBottom: SPACING.md,
    borderWidth: 1,
    minHeight: COMPONENT_SIZE.card.compact,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.lg,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  headerContent: {
    flex: 1,
  },
  title: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: 17,
    lineHeight: 22,
  },
  subtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.md,
    lineHeight: 18,
    marginTop: SPACING.xxs,
  },
  arrow: {
    opacity: 0.7,
  },
  features: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: SPACING.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  feature: {
    flex: 1,
    alignItems: 'center',
  },
  featureIconContainer: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.md,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  featureLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    lineHeight: 14,
    textAlign: 'center',
  },
});

export const ProfileSupportCard = memo(ProfileSupportCardComponent);
ProfileSupportCard.displayName = 'ProfileSupportCard';
export default ProfileSupportCard;
