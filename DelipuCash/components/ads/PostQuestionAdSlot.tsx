/**
 * PostQuestionAdSlot — Post-Answer Native Ad Component
 *
 * Shown after a user submits an answer (reward question, instant reward, or Q&A).
 * Appears at natural break points only — never during active answering.
 *
 * 2026 Best Practices:
 * - FadeIn animation with subtle haptic on appearance
 * - "Sponsored" pill with glassmorphism styling
 * - "Why this ad?" feedback link via AdFeedbackModal
 * - WCAG 2.2 AA accessibility (labels, roles, reduced-motion support, 44dp touch targets)
 * - Frequency-capped via useQuizAdPlacement (1 ad per 3 questions)
 * - Premium users see nothing (gated upstream)
 * - Renders null when no ad or frequency cap blocks
 * - Impression guard resets when ad changes (no double-tracking)
 *
 * Inspired by: Duolingo lesson-end ads, Kahoot! between-round ads
 */

import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, AccessibilityInfo } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Info, X } from 'lucide-react-native';
import { SmartAd } from './AdComponent';
import { AdFeedbackModal } from './AdFeedbackModal';
import { useAdUIStore } from '@/store/AdUIStore';
import { AdFrequencyManager } from '@/services/adFrequencyManager';
import { triggerHaptic } from '@/utils/quiz-utils';
import { useReducedMotion } from '@/utils/accessibility';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';
import {
  BORDER_WIDTH,
  COMPONENT_SIZE,
  ICON_SIZE,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
  withAlpha,
} from '@/utils/theme';
import type { Ad } from '@/types';

const IAB_DISPLAY_MS = 1000;
const IAB_VIDEO_MS = 2000;

export interface PostQuestionAdSlotProps {
  ad: Ad | null;
  onImpression?: () => void;
  onAdClick?: (ad: Ad) => void;
  onDismiss?: () => void;
}

export const PostQuestionAdSlot = memo(function PostQuestionAdSlot({
  ad,
  onImpression,
  onAdClick,
  onDismiss,
}: PostQuestionAdSlotProps) {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const dismissAdInStore = useAdUIStore((s) => s.dismissAd);
  const [dismissedAdId, setDismissedAdId] = useState<string | null>(null);
  const [showFeedback, setShowFeedback] = useState(false);
  const [feedbackAdSnapshot, setFeedbackAdSnapshot] = useState<Ad | null>(null);
  const impressionTrackedForRef = useRef<string | null>(null);
  const pendingDismissAfterFeedbackRef = useRef(false);

  const dismissed = ad != null && dismissedAdId === ad.id;

  useEffect(() => {
    if (!ad || dismissed || impressionTrackedForRef.current === ad.id) return;
    const minMs = ad.videoUrl ? IAB_VIDEO_MS : IAB_DISPLAY_MS;
    const timer = setTimeout(() => {
      if (impressionTrackedForRef.current === ad.id) return;
      impressionTrackedForRef.current = ad.id;
      if (!reducedMotion) {
        triggerHaptic('light');
      }
      onImpression?.();
      AccessibilityInfo.announceForAccessibility('Sponsored content loaded below your answer');
    }, minMs);
    return () => clearTimeout(timer);
  }, [ad, dismissed, onImpression, reducedMotion]);

  const handleDismiss = useCallback(() => {
    if (!reducedMotion) {
      triggerHaptic('light');
    }
    if (ad) {
      setDismissedAdId(ad.id);
      dismissAdInStore(ad.id);
      AdFrequencyManager.recordDismissal(ad.id).catch(() => {});
    }
    onDismiss?.();
  }, [ad, dismissAdInStore, onDismiss, reducedMotion]);

  const handleWhyThisAd = useCallback(() => {
    if (!reducedMotion) {
      triggerHaptic('light');
    }
    if (ad) {
      setFeedbackAdSnapshot(ad);
      setShowFeedback(true);
    }
  }, [ad, reducedMotion]);

  const handleFeedbackSubmitted = useCallback(() => {
    pendingDismissAfterFeedbackRef.current = true;
  }, []);

  const handleCloseFeedback = useCallback(() => {
    setShowFeedback(false);
    if (pendingDismissAfterFeedbackRef.current) {
      pendingDismissAfterFeedbackRef.current = false;
      const targetAd = feedbackAdSnapshot ?? ad;
      if (targetAd) {
        setDismissedAdId(targetAd.id);
      }
      onDismiss?.();
    }
    setFeedbackAdSnapshot(null);
  }, [ad, feedbackAdSnapshot, onDismiss]);

  const handleAdClick = useCallback((clickedAd: Ad) => {
    triggerHaptic('medium');
    onAdClick?.(clickedAd);
  }, [onAdClick]);

  const feedbackModal = showFeedback && feedbackAdSnapshot ? (
    <AdFeedbackModal
      visible={showFeedback}
      onClose={handleCloseFeedback}
      ad={feedbackAdSnapshot}
      onFeedback={handleFeedbackSubmitted}
    />
  ) : null;

  if (!ad || dismissed) return feedbackModal;

  const enteringAnimation = reducedMotion
    ? undefined
    : FadeIn.delay(400).duration(300);

  const exitingAnimation = reducedMotion
    ? undefined
    : FadeOut.duration(200);

  return (
    <>
      <Animated.View
        entering={enteringAnimation}
        exiting={exitingAnimation}
        style={[
          styles.container,
          {
            backgroundColor: colors.card,
            borderColor: withAlpha(colors.border, 0.6),
          },
        ]}
      >
        <View style={styles.headerRow}>
          <View
            style={[
              styles.sponsoredPill,
              { backgroundColor: withAlpha(colors.textMuted, 0.1) },
            ]}
          >
            <Text
              maxFontSizeMultiplier={FONT_SCALE.label}
              style={[styles.sponsoredText, { color: colors.textMuted }]}
            >
              Sponsored
            </Text>
          </View>

          <View style={styles.headerActions}>
            <Pressable
              onPress={handleWhyThisAd}
              hitSlop={8}
              style={styles.iconButton}
              accessibilityRole="button"
              accessibilityLabel="Why am I seeing this ad?"
              accessibilityHint="Opens feedback about this advertisement"
            >
              <Info size={ICON_SIZE.sm} color={colors.textMuted} strokeWidth={1.5} />
            </Pressable>
            <Pressable
              onPress={handleDismiss}
              hitSlop={8}
              style={styles.iconButton}
              accessibilityRole="button"
              accessibilityLabel="Hide this ad"
            >
              <X size={ICON_SIZE.sm} color={colors.textMuted} strokeWidth={1.5} />
            </Pressable>
          </View>
        </View>

        <SmartAd
          ad={ad}
          onAdClick={handleAdClick}
          showSponsoredBadge={false}
          style={styles.adContent}
        />
      </Animated.View>

      {feedbackModal}
    </>
  );
});

const styles = StyleSheet.create({
  container: {
    marginTop: SPACING.lg,
    borderRadius: RADIUS.lg,
    borderWidth: BORDER_WIDTH.thin,
    padding: SPACING.md,
    gap: SPACING.sm,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sponsoredPill: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xxs,
    borderRadius: RADIUS.full,
  },
  sponsoredText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  iconButton: {
    minWidth: COMPONENT_SIZE.touchTarget,
    minHeight: COMPONENT_SIZE.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  adContent: {
    borderRadius: RADIUS.md,
    overflow: 'hidden',
  },
});
