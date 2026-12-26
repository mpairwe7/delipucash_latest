import React, { useEffect } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Modal,
  ScrollView,
  Platform,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import {
  ANIMATION,
  COMPONENT_SIZE,
  RADIUS,
  SHADOWS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
} from '@/utils/theme';
import { triggerHaptic } from '@/utils/quiz-utils';
import { FONT_SCALE, useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { useReducedMotion } from '@/utils/accessibility';

export interface ExploreFeature {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  title: string;
  description: string;
}

export interface ExploreModalProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  gradientColors: readonly [string, string, ...string[]];
  features: ExploreFeature[];
  actionText: string;
  onAction: () => void;
  testID?: string;
}

export function ExploreModal({
  visible,
  onClose,
  title,
  subtitle,
  icon,
  gradientColors,
  features,
  actionText,
  onAction,
  testID,
}: ExploreModalProps): React.ReactElement {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const {
    height,
    isTablet,
    contentPadding,
    modalMaxWidth,
    responsiveValue,
  } = useResponsiveLayout();

  const opacity = useSharedValue(0);
  const translateY = useSharedValue(50);
  const scale = useSharedValue(0.9);

  useEffect(() => {
    if (visible) {
      if (reduceMotion) {
        opacity.value = 1;
        translateY.value = 0;
        scale.value = 1;
      } else {
        opacity.value = withTiming(1, { duration: ANIMATION.duration.slow });
        translateY.value = withSpring(0, ANIMATION.spring.gentle);
        scale.value = withSpring(1, ANIMATION.spring.snappy);
      }
    } else if (reduceMotion) {
      opacity.value = 0;
      translateY.value = 0;
      scale.value = 1;
    } else {
      opacity.value = withTiming(0, { duration: ANIMATION.duration.normal });
      translateY.value = withTiming(50, { duration: ANIMATION.duration.normal });
      scale.value = withTiming(0.9, { duration: ANIMATION.duration.normal });
    }
  }, [visible, opacity, translateY, scale, reduceMotion]);

  const handleAction = () => {
    triggerHaptic('heavy');
    onAction();
  };

  const handleClose = () => {
    triggerHaptic('light');
    onClose();
  };

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  const modalStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }, { scale: scale.value }],
  }));

  const iconContainerSize = responsiveValue(100, 120, 140);

  return (
    <Modal
      visible={visible}
      animationType="none"
      transparent
      onRequestClose={handleClose}
      testID={testID}
    >
      <Animated.View
        style={[styles.overlay, { backgroundColor: colors.backdrop }, overlayStyle]}
      >
        <Pressable
          style={styles.backdrop}
          onPress={handleClose}
          accessibilityLabel="Close modal"
          accessibilityRole="button"
        />

        <Animated.View
          style={[
            styles.modalContainer,
            {
              backgroundColor: colors.card,
              width: isTablet ? '70%' : '90%',
              maxWidth: modalMaxWidth,
              maxHeight: height * 0.85,
            },
            modalStyle,
          ]}
        >
          <LinearGradient
            colors={gradientColors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.header, { paddingTop: Math.max(insets.top, SPACING.xl) }]}
          >
            <Pressable
              style={[
                styles.closeButton,
                { top: Math.max(insets.top, SPACING.base) },
              ]}
              onPress={handleClose}
              accessibilityLabel="Close"
              accessibilityRole="button"
              accessibilityHint="Tap to close this modal"
            >
              <MaterialCommunityIcons name="close" size={24} color="white" />
            </Pressable>

            <View style={styles.heroSection}>
              <View
                style={[
                  styles.iconContainer,
                  {
                    width: iconContainerSize,
                    height: iconContainerSize,
                    borderRadius: iconContainerSize / 2,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name={icon}
                  size={responsiveValue(50, 60, 80)}
                  color="white"
                />
              </View>
              <Text
                accessibilityRole="header"
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.heading}
                style={[
                  styles.title,
                  { fontSize: responsiveValue(22, 26, 32) },
                ]}
              >
                {title}
              </Text>
              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.body}
                style={[
                  styles.subtitle,
                  { fontSize: responsiveValue(14, 16, 18) },
                ]}
              >
                {subtitle}
              </Text>
            </View>

            <View style={styles.decorativeCircle1} />
            <View style={styles.decorativeCircle2} />
          </LinearGradient>

          <ScrollView
            style={styles.content}
            contentContainerStyle={{ padding: contentPadding }}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.featuresContainer}>
              <Text
                accessibilityRole="header"
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.heading}
                style={[
                  styles.sectionTitle,
                  {
                    color: colors.text,
                    fontSize: responsiveValue(16, 18, 20),
                  },
                ]}
              >
                What you&apos;ll find:
              </Text>

              {features.map((feature, index) => (
                <View
                  key={index}
                  style={[
                    styles.featureItem,
                    {
                      backgroundColor: colors.elevated,
                      borderLeftColor: gradientColors[0],
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.featureIcon,
                      { backgroundColor: colors.primarySubtle },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={feature.icon}
                      size={responsiveValue(20, 22, 24)}
                      color={colors.primaryAccent}
                    />
                  </View>
                  <View style={styles.featureText}>
                    <Text
                      allowFontScaling
                      maxFontSizeMultiplier={FONT_SCALE.label}
                      style={[
                        styles.featureTitle,
                        {
                          color: colors.text,
                          fontSize: responsiveValue(14, 15, 16),
                        },
                      ]}
                    >
                      {feature.title}
                    </Text>
                    <Text
                      allowFontScaling
                      maxFontSizeMultiplier={FONT_SCALE.body}
                      style={[
                        styles.featureDescription,
                        {
                          color: colors.textMuted,
                          fontSize: responsiveValue(12, 13, 14),
                        },
                      ]}
                    >
                      {feature.description}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </ScrollView>

          <View
            style={[
              styles.footer,
              {
                borderTopColor: colors.border,
                paddingHorizontal: contentPadding,
                paddingBottom: Math.max(insets.bottom, SPACING.lg),
              },
            ]}
          >
            <Pressable
              style={styles.actionButton}
              onPress={handleAction}
              accessibilityLabel={actionText}
              accessibilityRole="button"
              accessibilityHint="Tap to start this activity"
            >
              <LinearGradient
                colors={gradientColors}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.actionButtonGradient}
              >
                <MaterialCommunityIcons name={icon} size={22} color="white" />
                <Text
                  allowFontScaling
                  maxFontSizeMultiplier={FONT_SCALE.button}
                  style={styles.actionButtonText}
                >
                  {actionText}
                </Text>
              </LinearGradient>
            </Pressable>
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  modalContainer: {
    borderRadius: RADIUS['2xl'],
    overflow: 'hidden',
    ...SHADOWS.xl,
  },
  header: {
    paddingBottom: 30,
    paddingHorizontal: SPACING.xl,
    position: 'relative',
    overflow: 'hidden',
  },
  closeButton: {
    position: 'absolute',
    right: SPACING.lg,
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.full,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  heroSection: {
    alignItems: 'center',
    marginTop: SPACING.lg,
  },
  iconContainer: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.lg,
    ...SHADOWS.lg,
  },
  title: {
    fontFamily: Platform.OS === 'ios' ? 'System' : TYPOGRAPHY.fontFamily.bold,
    fontWeight: '700',
    color: 'white',
    textAlign: 'center',
    marginBottom: SPACING.sm,
    textShadowColor: 'rgba(0, 0, 0, 0.2)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 4,
  },
  subtitle: {
    fontFamily: Platform.OS === 'ios' ? 'System' : TYPOGRAPHY.fontFamily.regular,
    color: 'rgba(255, 255, 255, 0.92)',
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.1)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  decorativeCircle1: {
    position: 'absolute',
    top: -30,
    right: -30,
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  decorativeCircle2: {
    position: 'absolute',
    bottom: -20,
    left: -20,
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  content: {
    flex: 1,
  },
  featuresContainer: {
    marginBottom: SPACING.lg,
  },
  sectionTitle: {
    fontFamily: Platform.OS === 'ios' ? 'System' : TYPOGRAPHY.fontFamily.bold,
    fontWeight: '700',
    marginBottom: SPACING.base,
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.base,
    borderRadius: RADIUS.lg,
    marginBottom: SPACING.md,
    borderLeftWidth: 4,
  },
  featureIcon: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.lg,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.base,
  },
  featureText: {
    flex: 1,
  },
  featureTitle: {
    fontFamily: Platform.OS === 'ios' ? 'System' : TYPOGRAPHY.fontFamily.medium,
    fontWeight: '600',
    marginBottom: SPACING.xxs,
  },
  featureDescription: {
    fontFamily: Platform.OS === 'ios' ? 'System' : TYPOGRAPHY.fontFamily.regular,
    lineHeight: 20,
  },
  footer: {
    paddingTop: SPACING.lg,
    borderTopWidth: 1,
  },
  actionButton: {
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    ...SHADOWS.md,
  },
  actionButtonGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: COMPONENT_SIZE.button.large,
    paddingVertical: SPACING.base,
    paddingHorizontal: SPACING.xl,
  },
  actionButtonText: {
    fontFamily: Platform.OS === 'ios' ? 'System' : TYPOGRAPHY.fontFamily.bold,
    fontWeight: '700',
    fontSize: 16,
    color: 'white',
    marginLeft: SPACING.sm,
  },
});

export default ExploreModal;
