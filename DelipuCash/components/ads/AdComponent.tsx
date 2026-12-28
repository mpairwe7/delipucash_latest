/**
 * AdComponent - Comprehensive Ad Rendering System
 * Google Ads / YouTube Ads inspired design with multiple variants
 * Design System Compliant - Accessibility, Interactivity, UI Consistency
 */

import React, { useEffect, useState, useCallback, memo, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInRight,
} from 'react-native-reanimated';
import type { Ad } from '../../types';
import { getBestThumbnailUrl } from '../../utils/thumbnail-utils';
import { getAdCtaLabel, openSafeAdUrl } from '../../utils/adUrl';
import { useReducedMotion } from '@/utils/accessibility';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';
import { COMPONENT_SIZE, useTheme, withAlpha } from '@/utils/theme';
import VideoAdComponent from './VideoAdComponent';

// ============================================================================
// CONSTANTS
// ============================================================================

const COLORS = {
  primary: '#0FC2C0',
  primaryDark: '#0A8F8D',
  secondary: '#007B55',
  success: '#388E3C',
  warning: '#F9A825',
  error: '#D32F2F',
  text: '#263238',
  textSecondary: '#607D8B',
  textMuted: '#90A4AE',
  background: '#FFFFFF',
  surface: '#F5F5F5',
  surfaceElevated: '#FAFAFA',
  overlay: 'rgba(0, 0, 0, 0.6)',
  overlayLight: 'rgba(0, 0, 0, 0.3)',
  border: '#E0E0E0',
  borderLight: '#EEEEEE',
  google: '#4285F4',
  youtube: '#FF0000',
};

const FONTS = {
  regular: Platform.OS === 'ios' ? 'Avenir' : 'sans-serif',
  medium: Platform.OS === 'ios' ? 'Avenir-Medium' : 'sans-serif-medium',
  bold: Platform.OS === 'ios' ? 'Avenir-Heavy' : 'sans-serif-medium',
};

// ============================================================================
// CTA CONFIGURATION - Industry Standard Call-to-Action Mapping
// ============================================================================

type CTAType = 'learn_more' | 'shop_now' | 'sign_up' | 'download' | 'book_now' |
  'contact_us' | 'get_quote' | 'get_offer' | 'subscribe' | 'watch_more' | 'watch_now' | 'watch_video' | 'play_now' | 'apply_now';

interface CTAConfig {
  label: string;
  icon: string;
  accessibilityHint: string;
  variant: 'default' | 'primary' | 'outline';
}

const CTA_CONFIG: Record<CTAType, CTAConfig> = {
  learn_more: {
    label: getAdCtaLabel('learn_more'),
    icon: 'information-circle-outline',
    accessibilityHint: 'Opens more information about this product or service',
    variant: 'primary',
  },
  shop_now: {
    label: getAdCtaLabel('shop_now'),
    icon: 'cart-outline',
    accessibilityHint: 'Opens the shopping page for this product',
    variant: 'primary',
  },
  sign_up: {
    label: getAdCtaLabel('sign_up'),
    icon: 'person-add-outline',
    accessibilityHint: 'Opens registration page',
    variant: 'primary',
  },
  download: {
    label: getAdCtaLabel('download'),
    icon: 'download-outline',
    accessibilityHint: 'Downloads the app or file',
    variant: 'primary',
  },
  book_now: {
    label: getAdCtaLabel('book_now'),
    icon: 'calendar-outline',
    accessibilityHint: 'Opens booking page',
    variant: 'primary',
  },
  contact_us: {
    label: getAdCtaLabel('contact_us'),
    icon: 'mail-outline',
    accessibilityHint: 'Opens contact page',
    variant: 'outline',
  },
  get_quote: {
    label: getAdCtaLabel('get_quote'),
    icon: 'document-text-outline',
    accessibilityHint: 'Opens quote request page',
    variant: 'outline',
  },
  get_offer: {
    label: getAdCtaLabel('get_offer'),
    icon: 'pricetag-outline',
    accessibilityHint: 'Opens the promotional offer page',
    variant: 'primary',
  },
  subscribe: {
    label: getAdCtaLabel('subscribe'),
    icon: 'notifications-outline',
    accessibilityHint: 'Opens subscription page',
    variant: 'primary',
  },
  watch_more: {
    label: getAdCtaLabel('watch_more'),
    icon: 'play-circle-outline',
    accessibilityHint: 'Plays video content',
    variant: 'primary',
  },
  watch_now: {
    label: 'Watch Now',
    icon: 'play-circle-outline',
    accessibilityHint: 'Plays video content',
    variant: 'primary',
  },
  watch_video: {
    label: getAdCtaLabel('watch_video'),
    icon: 'play-circle-outline',
    accessibilityHint: 'Plays video content',
    variant: 'primary',
  },
  play_now: {
    label: 'Play Now',
    icon: 'game-controller-outline',
    accessibilityHint: 'Opens game or interactive content',
    variant: 'primary',
  },
  apply_now: {
    label: getAdCtaLabel('apply_now'),
    icon: 'checkmark-circle-outline',
    accessibilityHint: 'Opens application form',
    variant: 'primary',
  },
};

// ============================================================================
// STATUS CONFIGURATION - Ad Approval Status Styling
// ============================================================================

type AdStatus = 'pending' | 'approved' | 'rejected' | 'paused' | 'completed';

interface StatusConfig {
  label: string;
  icon: string;
  color: string;
  backgroundColor: string;
}

const STATUS_CONFIG: Record<AdStatus, StatusConfig> = {
  pending: {
    label: 'Pending',
    icon: 'time-outline',
    color: '#F57C00',
    backgroundColor: 'rgba(245, 124, 0, 0.1)',
  },
  approved: {
    label: 'Approved',
    icon: 'checkmark-circle',
    color: '#388E3C',
    backgroundColor: 'rgba(56, 142, 60, 0.1)',
  },
  rejected: {
    label: 'Rejected',
    icon: 'close-circle',
    color: '#D32F2F',
    backgroundColor: 'rgba(211, 47, 47, 0.1)',
  },
  paused: {
    label: 'Paused',
    icon: 'pause-circle',
    color: '#607D8B',
    backgroundColor: 'rgba(96, 125, 139, 0.1)',
  },
  completed: {
    label: 'Completed',
    icon: 'checkmark-done-circle',
    color: '#1976D2',
    backgroundColor: 'rgba(25, 118, 210, 0.1)',
  },
};

const SHADOWS = {
  small: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 1,
  },
  medium: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 3,
  },
  large: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 5,
  },
};

// ============================================================================
// TYPES
// ============================================================================

export type AdVariant = 'standard' | 'featured' | 'banner' | 'compact' | 'native' | 'interstitial' | 'card';

export interface AdComponentProps {
  ad: Ad;
  variant?: AdVariant;
  onAdClick?: (ad: Ad) => void;
  onAdLoad?: () => void;
  onAdError?: (error: string) => void;
  onAdDismiss?: (ad: Ad) => void;
  onMorePress?: (ad: Ad) => void;
  onVideoComplete?: (ad: Ad) => void;
  showDismissButton?: boolean;
  showSponsoredBadge?: boolean;
  autoPlayVideo?: boolean;
  isVisible?: boolean;
  style?: any;
}

// ============================================================================
// CUSTOM HOOKS
// ============================================================================

const useThumbnail = (ad: Ad | null) => {
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [isLoadingThumbnail, setIsLoadingThumbnail] = useState(false);

  const adId = ad?.id;
  const rawThumb = ad?.thumbnailUrl;
  const rawImage = ad?.imageUrl;
  const rawVideo = ad?.videoUrl;

  useEffect(() => {
    let cancelled = false;

    if (!adId) {
      setThumbnailUrl(null);
      setIsLoadingThumbnail(false);
      return;
    }

    if (rawThumb && rawThumb.trim() !== '') {
      setThumbnailUrl(rawThumb);
      setIsLoadingThumbnail(false);
      return;
    }

    if (rawImage && rawImage.trim() !== '') {
      setThumbnailUrl(rawImage);
      setIsLoadingThumbnail(false);
      return;
    }

    if (rawVideo && rawVideo.trim() !== '') {
      setIsLoadingThumbnail(true);
      getBestThumbnailUrl({
        thumbnailUrl: rawThumb ?? undefined,
        videoUrl: rawVideo ?? undefined,
        imageUrl: rawImage ?? undefined,
      })
        .then((generated) => {
          if (!cancelled) setThumbnailUrl(generated);
        })
        .catch(() => {
          if (!cancelled) setThumbnailUrl(null);
        })
        .finally(() => {
          if (!cancelled) setIsLoadingThumbnail(false);
        });
    } else {
      setThumbnailUrl(null);
      setIsLoadingThumbnail(false);
    }

    return () => {
      cancelled = true;
    };
  }, [adId, rawThumb, rawImage, rawVideo]);

  return { thumbnailUrl, isLoadingThumbnail };
};

const useBaseAdComponent = ({
  ad,
  thumbnailUrl,
  onAdClick,
  onAdLoad,
  onAdError,
}: {
  ad: Ad | null;
  thumbnailUrl: string | null;
  onAdClick?: (ad: Ad) => void;
  onAdLoad?: () => void;
  onAdError?: (error: string) => void;
}) => {
  const [loading, setLoading] = useState(Boolean(thumbnailUrl));
  const [error, setError] = useState(false);
  const adId = ad?.id;

  useEffect(() => {
    setError(false);
    setLoading(Boolean(thumbnailUrl));
  }, [adId, thumbnailUrl]);

  const handlePress = useCallback(() => {
    if (!ad) return;
    openSafeAdUrl(ad.targetUrl).catch(() => {});
    onAdClick?.(ad);
  }, [ad, onAdClick]);

  const handleImageLoad = useCallback(() => {
    setLoading(false);
    onAdLoad?.();
  }, [onAdLoad]);

  const handleImageError = useCallback(() => {
    setLoading(false);
    setError(true);
    onAdError?.('Failed to load advertisement image');
  }, [onAdError]);

  return {
    loading,
    error,
    handlePress,
    handleImageLoad,
    handleImageError,
  };
};

// ============================================================================
// SUB-COMPONENTS
// ============================================================================

/**
 * Sponsored Badge Component
 */
const SponsoredBadge = memo(({ 
  variant = 'default',
  style,
}: { 
  variant?: 'default' | 'featured' | 'small';
  style?: any;
}) => {
  const { colors } = useTheme();
  const isSmall = variant === 'small';
  const isFeatured = variant === 'featured';

  return (
    <LinearGradient
      colors={[withAlpha(colors.primary, 0.95), withAlpha(colors.primary, 0.85)]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 0 }}
      style={[
        styles.sponsoredBadge,
        isSmall && styles.sponsoredBadgeSmall,
        isFeatured && styles.sponsoredBadgeFeatured,
        style,
      ]}
      accessibilityLabel="Sponsored ad"
    >
      <Text
        maxFontSizeMultiplier={FONT_SCALE.label}
        style={[
          styles.sponsoredText,
          { color: colors.primaryText },
          isSmall && styles.sponsoredTextSmall,
          isFeatured && styles.sponsoredTextFeatured,
        ]}
      >
        {isSmall ? 'Ad' : 'Sponsored'}
      </Text>
    </LinearGradient>
  );
});
SponsoredBadge.displayName = 'SponsoredBadge';

/**
 * Ad Action Button Component
 */
const AdActionButton = memo(({
  label,
  onPress,
  variant = 'default',
  icon,
}: {
  label: string;
  onPress: () => void;
  variant?: 'default' | 'primary' | 'outline';
  icon?: string;
}) => {
  const isPrimary = variant === 'primary';
  const isOutline = variant === 'outline';

  return (
    <TouchableOpacity
      style={[
        styles.actionButton,
        isPrimary && styles.actionButtonPrimary,
        isOutline && styles.actionButtonOutline,
      ]}
      onPress={onPress}
      accessible
      accessibilityLabel={label}
      accessibilityRole="button"
    >
      <Text
        style={[
          styles.actionButtonText,
          isPrimary && styles.actionButtonTextPrimary,
          isOutline && styles.actionButtonTextOutline,
        ]}
      >
        {label}
      </Text>
      {icon && (
        <Ionicons
          name={icon as any}
          size={16}
          color={isPrimary ? '#FFFFFF' : isOutline ? COLORS.primary : COLORS.success}
        />
      )}
    </TouchableOpacity>
  );
});
AdActionButton.displayName = 'AdActionButton';

/**
 * Image Placeholder Component
 */
const ImagePlaceholder = memo(({ 
  size = 'medium',
  text = 'Sponsored',
}: { 
  size?: 'small' | 'medium' | 'large';
  text?: string;
}) => {
  const { colors } = useTheme();
  const iconSize = size === 'small' ? 24 : size === 'large' ? 48 : 32;

  return (
    <View style={[styles.placeholderGradient, { backgroundColor: colors.secondary }]}>
      <Ionicons name="megaphone-outline" size={iconSize} color={colors.primaryAccent} />
      <Text
        maxFontSizeMultiplier={FONT_SCALE.label}
        style={[styles.placeholderText, { color: colors.textMuted }, size === 'small' && styles.placeholderTextSmall]}
      >
        {text}
      </Text>
    </View>
  );
});
ImagePlaceholder.displayName = 'ImagePlaceholder';

/**
 * Dynamic CTA Button - Renders appropriate CTA based on ad.callToAction
 */
const DynamicCTAButton = memo(({
  callToAction,
  onPress,
  size = 'medium',
  fullWidth = false,
}: {
  callToAction?: CTAType;
  onPress: () => void;
  size?: 'small' | 'medium' | 'large';
  fullWidth?: boolean;
}) => {
  const { colors } = useTheme();
  const ctaType = callToAction || 'learn_more';
  const config = CTA_CONFIG[ctaType] || CTA_CONFIG.learn_more;

  const fontSize = size === 'small' ? 12 : size === 'large' ? 16 : 14;
  const iconSize = size === 'small' ? 14 : size === 'large' ? 20 : 16;
  const paddingVertical = size === 'small' ? 8 : size === 'large' ? 14 : 11;
  const paddingHorizontal = size === 'small' ? 12 : size === 'large' ? 22 : 16;
  const fgColor = config.variant === 'primary' ? colors.onSuccess : colors.primaryAccent;

  return (
    <TouchableOpacity
      style={[
        styles.dynamicCtaButton,
        config.variant === 'primary' && { backgroundColor: colors.success },
        config.variant === 'outline' && { borderWidth: 1.5, borderColor: colors.primary, backgroundColor: 'transparent' },
        { paddingVertical, paddingHorizontal },
        fullWidth && styles.dynamicCtaButtonFullWidth,
      ]}
      onPress={onPress}
      hitSlop={size === 'small' ? { top: 6, bottom: 6, left: 4, right: 4 } : undefined}
      accessibilityLabel={config.label}
      accessibilityRole="button"
      accessibilityHint={config.accessibilityHint}
    >
      <Ionicons
        name={config.icon as any}
        size={iconSize}
        color={fgColor}
        style={styles.dynamicCtaIcon}
      />
      <Text
        maxFontSizeMultiplier={FONT_SCALE.button}
        style={[
          styles.dynamicCtaText,
          { color: fgColor, fontSize, fontFamily: config.variant === 'primary' ? FONTS.bold : FONTS.medium },
        ]}
      >
        {config.label}
      </Text>
      <Ionicons
        name="chevron-forward"
        size={iconSize}
        color={fgColor}
      />
    </TouchableOpacity>
  );
});
DynamicCTAButton.displayName = 'DynamicCTAButton';

/**
 * Status Badge Component - Shows ad approval/status state
 */
const StatusBadge = memo(({
  status,
  showLabel = true,
  size = 'medium',
}: {
  status?: AdStatus;
  showLabel?: boolean;
  size?: 'small' | 'medium' | 'large';
}) => {
  const statusType = status || 'pending';
  const config = STATUS_CONFIG[statusType] || STATUS_CONFIG.pending;

  const iconSize = size === 'small' ? 12 : size === 'large' ? 18 : 14;
  const fontSize = size === 'small' ? 9 : size === 'large' ? 12 : 10;
  const paddingVertical = size === 'small' ? 3 : size === 'large' ? 6 : 4;
  const paddingHorizontal = size === 'small' ? 6 : size === 'large' ? 12 : 8;

  return (
    <View
      style={[
        styles.statusBadge,
        { backgroundColor: config.backgroundColor, paddingVertical, paddingHorizontal },
      ]}
      accessible
      accessibilityLabel={`Ad status: ${config.label}`}
      accessibilityRole="text"
    >
      <Ionicons
        name={config.icon as any}
        size={iconSize}
        color={config.color}
      />
      {showLabel && (
        <Text style={[styles.statusBadgeText, { color: config.color, fontSize }]}>
          {config.label}
        </Text>
      )}
    </View>
  );
});
StatusBadge.displayName = 'StatusBadge';

/**
 * Headline Component - Displays ad headline/tagline
 */
const AdHeadline = memo(({
  headline,
  style,
}: {
  headline?: string | null;
  style?: any;
}) => {
  const { colors } = useTheme();
  if (!headline) return null;

  return (
    <Text
      maxFontSizeMultiplier={FONT_SCALE.label}
      style={[styles.adHeadline, { color: colors.primaryAccent }, style]}
      numberOfLines={1}
      accessibilityRole="header"
    >
      {headline}
    </Text>
  );
});
AdHeadline.displayName = 'AdHeadline';

/**
 * Performance Metrics Badge - Shows impressions/CTR for transparency
 */
const PerformanceMetrics = memo(({
  impressions,
  clicks,
  compact = false,
}: {
  impressions?: number;
  clicks?: number;
  conversions?: number;
  compact?: boolean;
}) => {
  const { colors } = useTheme();
  if (!impressions && impressions !== 0) return null;

  const ctr = impressions > 0 && clicks ? ((clicks / impressions) * 100).toFixed(1) : '0.0';

  const formatNumber = (num: number) => {
    if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
    if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
    return num.toString();
  };

  if (compact) {
    return (
      <View style={styles.performanceMetricsCompact} accessibilityLabel={`${formatNumber(impressions)} impressions`}>
        <Ionicons name="eye-outline" size={12} color={colors.textMuted} />
        <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.performanceMetricsTextCompact, { color: colors.textMuted }]}>
          {formatNumber(impressions)}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.performanceMetrics} accessibilityLabel={`${formatNumber(impressions)} impressions, ${ctr}% click rate`}>
      <View style={styles.performanceMetricsItem}>
        <Ionicons name="eye-outline" size={14} color={colors.textMuted} />
        <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.performanceMetricsText, { color: colors.textMuted }]}>
          {formatNumber(impressions)}
        </Text>
      </View>
      {clicks !== undefined && (
        <View style={styles.performanceMetricsItem}>
          <Ionicons name="trending-up-outline" size={14} color={colors.textMuted} />
          <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.performanceMetricsText, { color: colors.textMuted }]}>
            {ctr}%
          </Text>
        </View>
      )}
    </View>
  );
});
PerformanceMetrics.displayName = 'PerformanceMetrics';

// ============================================================================
// AD VARIANT COMPONENTS
// ============================================================================

/**
 * Standard Ad Component
 */
const StandardAdComponent = ({ 
  ad, 
  onAdClick, 
  onAdLoad, 
  onAdError,
  showSponsoredBadge = true,
  style 
}: AdComponentProps) => {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const validAd = ad?.id && ad?.title ? ad : null;
  const { thumbnailUrl, isLoadingThumbnail } = useThumbnail(validAd);
  const { loading, error, handlePress, handleImageLoad, handleImageError } = useBaseAdComponent({
    ad: validAd,
    thumbnailUrl,
    onAdClick,
    onAdLoad,
    onAdError,
  });

  if (!validAd) return null;

  return (
    <Animated.View 
      style={[
        styles.standardAdContainer,
        { backgroundColor: colors.card, borderColor: colors.border },
        style,
      ]}
      entering={reduceMotion ? undefined : FadeInDown.duration(300)}
    >
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={handlePress}
        style={styles.adTouchable}
        accessibilityLabel={`Sponsored: ${ad.title}. ${ad.description}`}
        accessibilityRole="button"
        accessibilityHint="Tap to learn more about this advertisement"
      >
        <View style={styles.standardAdContent}>
          <View style={[styles.standardAdImageContainer, { backgroundColor: colors.secondary }]}>
            {(loading || isLoadingThumbnail) && (
              <View style={[styles.loadingContainer, { backgroundColor: colors.secondary }]}>
                <ActivityIndicator size="small" color={colors.primaryAccent} />
              </View>
            )}

            {error ? (
              <View style={[styles.errorContainer, { backgroundColor: colors.secondary }]}>
                <Ionicons name="image-outline" size={32} color={colors.textMuted} />
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.errorText, { color: colors.textMuted }]}>
                  Image unavailable
                </Text>
              </View>
            ) : thumbnailUrl ? (
              <Image
                source={{ uri: thumbnailUrl }}
                style={styles.standardAdImage}
                contentFit="cover"
                recyclingKey={ad.id}
                transition={reduceMotion ? 0 : 180}
                onLoad={handleImageLoad}
                onError={handleImageError}
              />
            ) : (
              <ImagePlaceholder size="medium" />
            )}

            {showSponsoredBadge && <SponsoredBadge style={styles.standardSponsoredPosition} />}
          </View>

          <View style={styles.standardAdTextContent}>
            <AdHeadline headline={ad.headline} style={styles.standardAdHeadline} />
            <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.standardAdTitle, { color: colors.text }]} numberOfLines={2}>
              {ad.title}
            </Text>
            <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.standardAdDescription, { color: colors.textSecondary }]} numberOfLines={2}>
              {ad.description}
            </Text>
            <View style={styles.standardAdFooter}>
              <PerformanceMetrics impressions={ad.impressions} clicks={ad.clicks} compact />
              <DynamicCTAButton
                callToAction={ad.callToAction as CTAType}
                onPress={handlePress}
                size="small"
              />
            </View>
          </View>
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
};
StandardAdComponent.displayName = 'StandardAd';
export const StandardAd = memo(StandardAdComponent);

const FeaturedAdComponent = ({
  ad,
  onAdClick,
  onAdLoad,
  onAdError,
  onVideoComplete,
  showSponsoredBadge = true,
  autoPlayVideo = false,
  isVisible = true,
  style,
}: AdComponentProps) => {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const validAd = ad?.id && ad?.title ? ad : null;
  const { thumbnailUrl, isLoadingThumbnail } = useThumbnail(validAd);
  const { loading, error, handlePress, handleImageLoad, handleImageError } = useBaseAdComponent({
    ad: validAd,
    thumbnailUrl,
    onAdClick,
    onAdLoad,
    onAdError,
  });

  if (!validAd) return null;

  const hasVideo = ad.videoUrl && ad.videoUrl.trim() !== '';

  if (hasVideo) {
    return (
      <Animated.View 
        style={[
          styles.featuredAdContainer,
          { backgroundColor: colors.card, borderColor: colors.border },
          style,
        ]}
        entering={reduceMotion ? undefined : FadeInDown.duration(300)}
      >
        <VideoAdComponent
          ad={ad}
          onAdClick={onAdClick}
          onAdLoad={onAdLoad}
          onAdError={onAdError}
          onVideoComplete={onVideoComplete}
          autoPlay={autoPlayVideo}
          isVisible={isVisible}
          muted={true}
          loop={true}
          showControls={true}
          showThumbnail={true}
          aspectRatio={16 / 9}
          maxHeight={280}
        />
        
        <View style={styles.featuredAdContent}>
          <AdHeadline headline={ad.headline} style={styles.featuredAdHeadline} />
          <Text maxFontSizeMultiplier={FONT_SCALE.heading} style={[styles.featuredAdTitle, { color: colors.text }]}>
            {ad.title}
          </Text>
          <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.featuredAdDescription, { color: colors.textSecondary }]} numberOfLines={2}>
            {ad.description}
          </Text>
          <View style={styles.featuredAdFooter}>
            <PerformanceMetrics impressions={ad.impressions} clicks={ad.clicks} />
            <DynamicCTAButton
              callToAction={ad.callToAction as CTAType} 
              onPress={handlePress}
              size="medium"
            />
          </View>
        </View>
      </Animated.View>
    );
  }

  return (
    <Animated.View 
      style={[
        styles.featuredAdContainer,
        { backgroundColor: colors.card, borderColor: colors.border },
        style,
      ]}
      entering={reduceMotion ? undefined : FadeInDown.duration(300)}
    >
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={handlePress}
        style={styles.adTouchable}
        accessibilityLabel={`Sponsored: ${ad.title}. ${ad.description}`}
        accessibilityRole="button"
      >
        <View style={[styles.featuredAdImageContainer, { backgroundColor: colors.secondary }]}>
          {(loading || isLoadingThumbnail) && (
            <View style={[styles.loadingContainer, { backgroundColor: colors.secondary }]}>
              <ActivityIndicator size="large" color={colors.primaryAccent} />
            </View>
          )}

          {error ? (
            <View style={[styles.errorContainer, { backgroundColor: colors.secondary }]}>
              <Ionicons name="alert-circle-outline" size={40} color={colors.textMuted} />
              <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.errorText, { color: colors.textMuted }]}>
                Media unavailable
              </Text>
            </View>
          ) : thumbnailUrl ? (
            <Image
              source={{ uri: thumbnailUrl }}
              style={styles.featuredAdImage}
              contentFit="cover"
              recyclingKey={ad.id}
              transition={reduceMotion ? 0 : 180}
              onLoad={handleImageLoad}
              onError={handleImageError}
            />
          ) : (
            <ImagePlaceholder size="large" text="Sponsored" />
          )}

          {showSponsoredBadge && (
            <SponsoredBadge variant="featured" style={styles.featuredSponsoredPosition} />
          )}
        </View>

        <View style={styles.featuredAdContent}>
          <AdHeadline headline={ad.headline} style={styles.featuredAdHeadline} />
          <Text maxFontSizeMultiplier={FONT_SCALE.heading} style={[styles.featuredAdTitle, { color: colors.text }]}>
            {ad.title}
          </Text>
          <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.featuredAdDescription, { color: colors.textSecondary }]} numberOfLines={2}>
            {ad.description}
          </Text>
          <View style={styles.featuredAdFooter}>
            <PerformanceMetrics impressions={ad.impressions} clicks={ad.clicks} />
            <DynamicCTAButton
              callToAction={ad.callToAction as CTAType} 
              onPress={handlePress}
              size="medium"
            />
          </View>
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
};
FeaturedAdComponent.displayName = 'FeaturedAd';
export const FeaturedAd = memo(FeaturedAdComponent);

const BannerAdComponent = ({ 
  ad, 
  onAdClick, 
  onAdLoad, 
  onAdError,
  onAdDismiss,
  showDismissButton = false,
  showSponsoredBadge = true,
  style 
}: AdComponentProps) => {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const validAd = ad?.id && ad?.title ? ad : null;
  const { thumbnailUrl, isLoadingThumbnail } = useThumbnail(validAd);
  const { loading, error, handlePress, handleImageLoad, handleImageError } = useBaseAdComponent({
    ad: validAd,
    thumbnailUrl,
    onAdClick,
    onAdLoad,
    onAdError,
  });

  const handleDismiss = useCallback(() => {
    if (validAd) onAdDismiss?.(validAd);
  }, [onAdDismiss, validAd]);

  if (!validAd) return null;

  return (
    <Animated.View 
      style={[
        styles.bannerAdContainer,
        { backgroundColor: colors.card, borderColor: colors.border },
        style,
      ]}
      entering={reduceMotion ? undefined : FadeInRight.duration(300)}
    >
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={handlePress}
        style={styles.bannerTouchable}
        accessibilityLabel={`Sponsored: ${ad.title}`}
        accessibilityRole="button"
      >
        <View style={styles.bannerContent}>
          <View style={[styles.bannerImageContainer, { backgroundColor: colors.secondary }]}>
            {(loading || isLoadingThumbnail) && (
              <View style={[styles.loadingContainer, { backgroundColor: colors.secondary }]}>
                <ActivityIndicator size="small" color={colors.primaryAccent} />
              </View>
            )}

            {error ? (
              <View style={[styles.errorContainer, { backgroundColor: colors.secondary }]}>
                <Ionicons name="image-outline" size={24} color={colors.textMuted} />
              </View>
            ) : thumbnailUrl ? (
              <Image
                source={{ uri: thumbnailUrl }}
                style={styles.bannerImage}
                contentFit="cover"
                recyclingKey={ad.id}
                transition={reduceMotion ? 0 : 180}
                onLoad={handleImageLoad}
                onError={handleImageError}
              />
            ) : (
              <ImagePlaceholder size="small" text="Ad" />
            )}
          </View>

          <View style={styles.bannerTextContent}>
            <View style={styles.bannerHeader}>
              <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.bannerTitle, { color: colors.text }]} numberOfLines={1}>
                {ad.title}
              </Text>
              {ad.headline && (
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.bannerHeadline, { color: colors.primaryAccent }]} numberOfLines={1}>
                  {ad.headline}
                </Text>
              )}
            </View>
            <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.bannerDescription, { color: colors.textSecondary }]} numberOfLines={2}>
              {ad.description}
            </Text>
            <View style={styles.bannerFooter}>
              {showSponsoredBadge && <SponsoredBadge variant="small" />}
              <DynamicCTAButton
                callToAction={ad.callToAction as CTAType}
                onPress={handlePress}
                size="small"
              />
            </View>
          </View>

          {showDismissButton && (
            <TouchableOpacity
              style={styles.dismissButton}
              onPress={handleDismiss}
              hitSlop={8}
              accessibilityLabel="Dismiss advertisement"
              accessibilityRole="button"
            >
              <Ionicons name="close" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
};
BannerAdComponent.displayName = 'BannerAd';
export const BannerAd = memo(BannerAdComponent);

const CompactAdComponent = ({ 
  ad, 
  onAdClick, 
  onAdLoad, 
  onAdError,
  showSponsoredBadge = true,
  style 
}: AdComponentProps) => {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const validAd = ad?.id && ad?.title ? ad : null;
  const { thumbnailUrl, isLoadingThumbnail } = useThumbnail(validAd);
  const { loading, error, handlePress, handleImageLoad, handleImageError } = useBaseAdComponent({
    ad: validAd,
    thumbnailUrl,
    onAdClick,
    onAdLoad,
    onAdError,
  });

  if (!validAd) return null;

  return (
    <Animated.View 
      style={[
        styles.compactAdContainer,
        { backgroundColor: colors.card, borderColor: colors.border },
        style,
      ]}
      entering={reduceMotion ? undefined : FadeIn.duration(250)}
    >
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={handlePress}
        style={styles.compactTouchable}
        accessibilityLabel={`Sponsored: ${ad.title}`}
        accessibilityRole="button"
      >
        <View style={styles.compactContent}>
          <View style={[styles.compactImageContainer, { backgroundColor: colors.secondary }]}>
            {(loading || isLoadingThumbnail) && (
              <View style={[styles.loadingContainer, { backgroundColor: colors.secondary }]}>
                <ActivityIndicator size="small" color={colors.primaryAccent} />
              </View>
            )}

            {error ? (
              <View style={[styles.errorContainer, { backgroundColor: colors.secondary }]}>
                <Ionicons name="image-outline" size={20} color={colors.textMuted} />
              </View>
            ) : thumbnailUrl ? (
              <Image
                source={{ uri: thumbnailUrl }}
                style={styles.compactImage}
                contentFit="cover"
                recyclingKey={ad.id}
                onLoad={handleImageLoad}
                onError={handleImageError}
              />
            ) : (
              <View style={[styles.compactPlaceholder, { backgroundColor: colors.secondary }]}>
                <Ionicons name="megaphone-outline" size={16} color={colors.textMuted} />
              </View>
            )}
          </View>

          <View style={styles.compactTextContent}>
            <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.compactTitle, { color: colors.text }]} numberOfLines={2}>
              {ad.title}
            </Text>
            {showSponsoredBadge && <SponsoredBadge variant="small" />}
          </View>
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
};
CompactAdComponent.displayName = 'CompactAd';
export const CompactAd = memo(CompactAdComponent);

const NativeAdComponent = ({
  ad,
  onAdClick,
  onAdLoad,
  onAdError,
  onMorePress,
  showSponsoredBadge = true,
  style,
}: AdComponentProps) => {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const validAd = ad?.id && ad?.title ? ad : null;
  const { thumbnailUrl, isLoadingThumbnail } = useThumbnail(validAd);
  const { loading, error, handlePress, handleImageLoad, handleImageError } = useBaseAdComponent({
    ad: validAd,
    thumbnailUrl,
    onAdClick,
    onAdLoad,
    onAdError,
  });

  const handleMorePress = useCallback(() => {
    if (validAd) onMorePress?.(validAd);
  }, [onMorePress, validAd]);

  if (!validAd) return null;

  return (
    <Animated.View 
      style={[
        styles.nativeAdContainer,
        { backgroundColor: colors.card, borderColor: colors.border },
        style,
      ]}
      entering={reduceMotion ? undefined : FadeInDown.duration(300)}
    >
      <TouchableOpacity
        activeOpacity={0.95}
        onPress={handlePress}
        style={styles.adTouchable}
        accessibilityLabel={`Sponsored: ${ad.title}. ${ad.description}`}
        accessibilityRole="button"
      >
        <View style={styles.nativeAdHeader}>
          <View style={styles.nativeAdAdvertiserInfo}>
            <View style={[styles.nativeAdAvatar, { backgroundColor: colors.secondary }]}>
              <Ionicons name="business" size={16} color={colors.primaryAccent} />
            </View>
            <View>
              <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.nativeAdAdvertiserName, { color: colors.text }]}>
                Advertiser
              </Text>
              {showSponsoredBadge && (
                <View style={styles.nativeAdSponsoredRow}>
                  <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.nativeAdSponsoredText, { color: colors.textMuted }]}>
                    Sponsored
                  </Text>
                  <Ionicons name="earth" size={12} color={colors.textMuted} />
                </View>
              )}
            </View>
          </View>
          {onMorePress && (
            <TouchableOpacity
              style={styles.nativeAdMenuButton}
              onPress={handleMorePress}
              hitSlop={8}
              accessibilityLabel="Ad options"
              accessibilityRole="button"
            >
              <Ionicons name="ellipsis-horizontal" size={20} color={colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>

        <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.nativeAdText, { color: colors.text }]}>
          {ad.description}
        </Text>

        <View style={[styles.nativeAdImageContainer, { backgroundColor: colors.secondary }]}>
          {(loading || isLoadingThumbnail) && (
            <View style={[styles.loadingContainer, { backgroundColor: colors.secondary }]}>
              <ActivityIndicator size="large" color={colors.primaryAccent} />
            </View>
          )}

          {error ? (
            <View style={[styles.errorContainer, { backgroundColor: colors.secondary }]}>
              <Ionicons name="image-outline" size={48} color={colors.textMuted} />
            </View>
          ) : thumbnailUrl ? (
            <Image
              source={{ uri: thumbnailUrl }}
              style={styles.nativeAdImage}
              contentFit="cover"
              recyclingKey={ad.id}
              transition={reduceMotion ? 0 : 180}
              onLoad={handleImageLoad}
              onError={handleImageError}
            />
          ) : (
            <ImagePlaceholder size="large" />
          )}
        </View>

        <View style={[styles.nativeAdCta, { backgroundColor: colors.secondary }]}>
          <View style={styles.nativeAdCtaInfo}>
            <AdHeadline headline={ad.headline} style={styles.nativeAdHeadline} />
            <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.nativeAdCtaTitle, { color: colors.text }]}>
              {ad.title}
            </Text>
            <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.nativeAdCtaDescription, { color: colors.textMuted }]} numberOfLines={1}>
              {ad.targetUrl || 'Learn more'}
            </Text>
          </View>
          <DynamicCTAButton
            callToAction={ad.callToAction as CTAType} 
            onPress={handlePress}
            size="medium"
          />
        </View>

        <View style={styles.nativeAdFooter}>
          <PerformanceMetrics impressions={ad.impressions} clicks={ad.clicks} />
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
};
NativeAdComponent.displayName = 'NativeAd';
export const NativeAd = memo(NativeAdComponent);

const CardAdComponent = ({
  ad,
  onAdClick,
  onAdLoad,
  onAdError,
  showSponsoredBadge = true,
  style,
}: AdComponentProps) => {
  const { width: screenWidth } = useWindowDimensions();
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const validAd = ad?.id && ad?.title ? ad : null;
  const { thumbnailUrl, isLoadingThumbnail } = useThumbnail(validAd);
  const { loading, error, handlePress, handleImageLoad, handleImageError } = useBaseAdComponent({
    ad: validAd,
    thumbnailUrl,
    onAdClick,
    onAdLoad,
    onAdError,
  });

  const cardWidth = useMemo(() => Math.min(screenWidth * 0.7, 340), [screenWidth]);

  if (!validAd) return null;

  return (
    <Animated.View 
      style={[
        styles.cardAdContainer,
        { width: cardWidth, backgroundColor: colors.card, borderColor: colors.border },
        style,
      ]}
      entering={reduceMotion ? undefined : FadeInDown.duration(300)}
    >
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={handlePress}
        style={styles.cardAdTouchable}
        accessibilityLabel={`Sponsored: ${ad.title}`}
        accessibilityRole="button"
      >
        <View style={[styles.cardAdImageContainer, { backgroundColor: colors.secondary }]}>
          {(loading || isLoadingThumbnail) && (
            <View style={[styles.loadingContainer, { backgroundColor: colors.secondary }]}>
              <ActivityIndicator size="large" color={colors.primaryAccent} />
            </View>
          )}

          {error ? (
            <View style={[styles.errorContainer, { backgroundColor: colors.secondary }]}>
              <Ionicons name="image-outline" size={40} color={colors.textMuted} />
            </View>
          ) : thumbnailUrl ? (
            <Image
              source={{ uri: thumbnailUrl }}
              style={styles.cardAdImage}
              contentFit="cover"
              recyclingKey={ad.id}
              transition={reduceMotion ? 0 : 180}
              onLoad={handleImageLoad}
              onError={handleImageError}
            />
          ) : (
            <ImagePlaceholder size="medium" />
          )}

          {showSponsoredBadge && <SponsoredBadge style={styles.cardSponsoredPosition} />}
        </View>

        <View style={styles.cardAdContent}>
          <AdHeadline headline={ad.headline} style={styles.cardAdHeadline} />
          <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.cardAdTitle, { color: colors.text }]} numberOfLines={2}>
            {ad.title}
          </Text>
          <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.cardAdDescription, { color: colors.textSecondary }]} numberOfLines={2}>
            {ad.description}
          </Text>
          <View style={styles.cardAdFooter}>
            <PerformanceMetrics impressions={ad.impressions} clicks={ad.clicks} compact />
            <DynamicCTAButton
              callToAction={ad.callToAction as CTAType}
              onPress={handlePress}
              size="small"
            />
          </View>
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
};
CardAdComponent.displayName = 'CardAd';
export const CardAd = memo(CardAdComponent);

const SmartAdComponent = ({
  ad,
  variant = 'standard',
  onAdClick,
  onAdLoad,
  onAdError,
  onAdDismiss,
  onMorePress,
  onVideoComplete,
  showDismissButton,
  showSponsoredBadge = true,
  autoPlayVideo,
  isVisible = true,
  style,
}: AdComponentProps & { variant?: AdVariant }) => {
  if (!ad || typeof ad !== 'object') return null;

  const determineAdType = (): AdVariant => {
    if (ad.type) {
      const typeMap: Record<string, AdVariant> = {
        regular: 'standard',
        featured: 'featured',
        banner: 'banner',
        compact: 'compact',
      };
      return typeMap[ad.type] || variant;
    }

    if (ad.videoUrl && ad.videoUrl.trim() !== '') {
      return 'featured';
    }

    return variant;
  };

  const adType = determineAdType();
  const commonProps = {
    ad,
    onAdClick,
    onAdLoad,
    onAdError,
    onAdDismiss,
    onMorePress,
    onVideoComplete,
    showDismissButton,
    showSponsoredBadge,
    autoPlayVideo,
    isVisible,
    style,
  };

  switch (adType) {
    case 'featured':
      return <FeaturedAd {...commonProps} />;
    case 'banner':
      return <BannerAd {...commonProps} />;
    case 'compact':
      return <CompactAd {...commonProps} />;
    case 'native':
      return <NativeAd {...commonProps} />;
    case 'card':
      return <CardAd {...commonProps} />;
    default:
      return <StandardAd {...commonProps} />;
  }
};
SmartAdComponent.displayName = 'SmartAd';
export const SmartAd = memo(SmartAdComponent);

// ============================================================================
// MAIN EXPORT
// ============================================================================

const AdComponent = SmartAd;

export default AdComponent;

// ============================================================================
// STYLES
// ============================================================================

const styles = StyleSheet.create({
  // Common
  adTouchable: {
    flex: 1,
  },
  loadingContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
  },
  errorContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
  },
  errorText: {
    marginTop: 8,
    color: COLORS.textMuted,
    fontFamily: FONTS.regular,
    fontSize: 12,
  },
  placeholderGradient: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  placeholderText: {
    marginTop: 8,
    color: '#1976D2',
    fontFamily: FONTS.medium,
    fontSize: 12,
  },
  placeholderTextSmall: {
    fontSize: 10,
    marginTop: 4,
  },

  // Sponsored Badge
  sponsoredBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  sponsoredBadgeSmall: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
  },
  sponsoredBadgeFeatured: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
  },
  sponsoredText: {
    color: '#FFFFFF',
    fontFamily: FONTS.bold,
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  sponsoredTextSmall: {
    fontSize: 8,
  },
  sponsoredTextFeatured: {
    fontSize: 11,
  },

  // Action Buttons
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  actionButtonPrimary: {
    backgroundColor: COLORS.success,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 8,
  },
  actionButtonOutline: {
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  actionButtonText: {
    color: COLORS.success,
    fontFamily: FONTS.medium,
    fontSize: 13,
  },
  actionButtonTextPrimary: {
    color: '#FFFFFF',
    fontFamily: FONTS.bold,
    fontSize: 14,
  },
  actionButtonTextOutline: {
    color: COLORS.primary,
    fontFamily: FONTS.medium,
  },

  // Dynamic CTA Button
  dynamicCtaButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    gap: 6,
  },
  dynamicCtaButtonPrimary: {
    backgroundColor: COLORS.success,
  },
  dynamicCtaButtonOutline: {
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    backgroundColor: 'transparent',
  },
  dynamicCtaButtonFullWidth: {
    flex: 1,
  },
  dynamicCtaIcon: {
    marginRight: 2,
  },
  dynamicCtaText: {
    fontFamily: FONTS.medium,
    color: COLORS.primary,
  },
  dynamicCtaTextPrimary: {
    color: '#FFFFFF',
    fontFamily: FONTS.bold,
  },
  dynamicCtaTextOutline: {
    color: COLORS.primary,
  },

  // Status Badge
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    gap: 4,
  },
  statusBadgeText: {
    fontFamily: FONTS.medium,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },

  // Ad Headline
  adHeadline: {
    fontSize: 11,
    fontFamily: FONTS.medium,
    color: COLORS.primary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 4,
  },

  // Performance Metrics
  performanceMetrics: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  performanceMetricsCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  performanceMetricsItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  performanceMetricsText: {
    fontSize: 12,
    fontFamily: FONTS.regular,
    color: COLORS.textMuted,
  },
  performanceMetricsTextCompact: {
    fontSize: 11,
    fontFamily: FONTS.regular,
    color: COLORS.textMuted,
  },

  // Standard Ad Footer
  standardAdFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  standardAdHeadline: {
    marginBottom: 2,
  },

  // Featured Ad Footer
  featuredAdFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  featuredAdHeadline: {
    marginBottom: 4,
  },

  // Banner Ad Updates
  bannerHeader: {
    marginBottom: 2,
  },
  bannerHeadline: {
    fontSize: 10,
    fontFamily: FONTS.medium,
    color: COLORS.primary,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  bannerFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },

  // Native Ad Updates
  nativeAdHeadline: {
    fontSize: 10,
    marginBottom: 2,
  },
  nativeAdFooter: {
    paddingHorizontal: 12,
    paddingBottom: 12,
  },

  // Card Ad Updates
  cardAdHeadline: {
    marginBottom: 4,
  },
  cardAdFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },

  // Standard Ad
  standardAdContainer: {
    backgroundColor: COLORS.background,
    borderRadius: 12,
    overflow: 'hidden',
    marginVertical: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.medium,
  },
  standardAdContent: {
    flexDirection: 'row',
    minHeight: 120,
  },
  standardAdImageContainer: {
    width: 120,
    height: '100%',
    backgroundColor: COLORS.surface,
    position: 'relative',
  },
  standardAdImage: {
    width: '100%',
    height: '100%',
  },
  standardSponsoredPosition: {
    position: 'absolute',
    top: 8,
    left: 8,
  },
  standardAdTextContent: {
    flex: 1,
    padding: 12,
    justifyContent: 'space-between',
  },
  standardAdTitle: {
    fontSize: 15,
    fontFamily: FONTS.bold,
    color: COLORS.text,
    marginBottom: 4,
    lineHeight: 20,
  },
  standardAdDescription: {
    fontSize: 13,
    fontFamily: FONTS.regular,
    color: COLORS.textSecondary,
    flex: 1,
    lineHeight: 18,
  },
  adActionContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  learnMoreText: {
    fontSize: 13,
    fontFamily: FONTS.medium,
    color: COLORS.success,
    marginRight: 4,
  },

  // Featured Ad
  featuredAdContainer: {
    backgroundColor: COLORS.background,
    borderRadius: 16,
    overflow: 'hidden',
    marginVertical: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.large,
  },
  featuredAdImageContainer: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: COLORS.surface,
    position: 'relative',
  },
  featuredAdImage: {
    width: '100%',
    height: '100%',
  },
  shimmerOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(200, 230, 201, 0.05)',
  },
  featuredSponsoredPosition: {
    position: 'absolute',
    top: 12,
    right: 12,
  },
  featuredAdContent: {
    padding: 16,
  },
  featuredAdTitle: {
    fontSize: 18,
    fontFamily: FONTS.bold,
    color: COLORS.text,
    marginBottom: 8,
  },
  featuredAdDescription: {
    fontSize: 14,
    fontFamily: FONTS.regular,
    color: COLORS.textSecondary,
    marginBottom: 16,
    lineHeight: 21,
  },
  featuredAdActionContainer: {
    alignItems: 'flex-start',
  },

  // Banner Ad
  bannerAdContainer: {
    backgroundColor: COLORS.background,
    borderRadius: 10,
    overflow: 'hidden',
    marginVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    minHeight: 84,
    ...SHADOWS.small,
  },
  bannerTouchable: {
    flex: 1,
  },
  bannerContent: {
    flexDirection: 'row',
    minHeight: 84,
    alignItems: 'stretch',
  },
  bannerImageContainer: {
    width: 84,
    minHeight: 84,
    backgroundColor: COLORS.surface,
  },
  bannerImage: {
    width: '100%',
    height: '100%',
  },
  bannerTextContent: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: 'center',
  },
  bannerTitle: {
    fontSize: 14,
    fontFamily: FONTS.bold,
    color: COLORS.text,
    marginBottom: 2,
  },
  bannerDescription: {
    fontSize: 12,
    fontFamily: FONTS.regular,
    color: COLORS.textSecondary,
    lineHeight: 16,
  },
  bannerSponsoredPosition: {
    position: 'absolute',
    top: 6,
    right: 6,
  },
  dismissButton: {
    minWidth: COMPONENT_SIZE.touchTarget,
    minHeight: COMPONENT_SIZE.touchTarget,
    justifyContent: 'center',
    alignItems: 'center',
  },

  compactAdContainer: {
    backgroundColor: COLORS.background,
    borderRadius: 8,
    overflow: 'hidden',
    marginVertical: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    minHeight: 56,
    ...SHADOWS.small,
  },
  compactTouchable: {
    flex: 1,
  },
  compactContent: {
    flexDirection: 'row',
    minHeight: 56,
    alignItems: 'center',
  },
  compactImageContainer: {
    width: 56,
    minHeight: 56,
    backgroundColor: COLORS.surface,
  },
  compactImage: {
    width: '100%',
    height: '100%',
  },
  compactPlaceholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
  },
  compactTextContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    gap: 8,
  },
  compactTitle: {
    flex: 1,
    fontSize: 13,
    fontFamily: FONTS.medium,
    color: COLORS.text,
  },

  // Native Ad (Facebook/Instagram style)
  nativeAdContainer: {
    backgroundColor: COLORS.background,
    marginVertical: 8,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.borderLight,
  },
  nativeAdHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
  },
  nativeAdAdvertiserInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  nativeAdAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  nativeAdAdvertiserName: {
    fontSize: 14,
    fontFamily: FONTS.bold,
    color: COLORS.text,
  },
  nativeAdSponsoredRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  nativeAdSponsoredText: {
    fontSize: 12,
    fontFamily: FONTS.regular,
    color: COLORS.textMuted,
  },
  nativeAdMenuButton: {
    minWidth: COMPONENT_SIZE.touchTarget,
    minHeight: COMPONENT_SIZE.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nativeAdText: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    fontSize: 14,
    fontFamily: FONTS.regular,
    color: COLORS.text,
    lineHeight: 20,
  },
  nativeAdImageContainer: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: COLORS.surface,
  },
  nativeAdImage: {
    width: '100%',
    height: '100%',
  },
  nativeAdCta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    backgroundColor: COLORS.surfaceElevated,
  },
  nativeAdCtaInfo: {
    flex: 1,
    marginRight: 12,
  },
  nativeAdCtaTitle: {
    fontSize: 14,
    fontFamily: FONTS.bold,
    color: COLORS.text,
  },
  nativeAdCtaDescription: {
    fontSize: 12,
    fontFamily: FONTS.regular,
    color: COLORS.textMuted,
  },
  nativeAdCtaButton: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 6,
  },
  nativeAdCtaButtonText: {
    color: '#FFFFFF',
    fontFamily: FONTS.bold,
    fontSize: 13,
  },

  // Card Ad
  cardAdContainer: {
    backgroundColor: COLORS.background,
    borderRadius: 12,
    overflow: 'hidden',
    marginRight: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.medium,
  },
  cardAdTouchable: {
    flex: 1,
  },
  cardAdImageContainer: {
    width: '100%',
    height: 140,
    backgroundColor: COLORS.surface,
    position: 'relative',
  },
  cardAdImage: {
    width: '100%',
    height: '100%',
  },
  cardSponsoredPosition: {
    position: 'absolute',
    top: 8,
    left: 8,
  },
  cardAdContent: {
    padding: 12,
  },
  cardAdTitle: {
    fontSize: 15,
    fontFamily: FONTS.bold,
    color: COLORS.text,
    marginBottom: 6,
  },
  cardAdDescription: {
    fontSize: 13,
    fontFamily: FONTS.regular,
    color: COLORS.textSecondary,
    marginBottom: 12,
    lineHeight: 18,
  },
});
