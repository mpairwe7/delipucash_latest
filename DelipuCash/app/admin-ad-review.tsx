import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Megaphone,
  RefreshCcw,
  ShieldCheck,
  Video,
  X,
  XCircle,
} from 'lucide-react-native';

import { PrimaryButton } from '@/components';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { useToast } from '@/components/ui/Toast';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { useApproveAd, usePendingAds, useRejectAd } from '@/services/adHooksRefactored';
import type { Ad } from '@/types';
import { useReducedMotion } from '@/utils/accessibility';
import { triggerHaptic } from '@/utils/quiz-utils';
import { canModerateAds } from '@/utils/permissions';
import {
  BORDER_WIDTH,
  COMPONENT_SIZE,
  ICON_SIZE,
  RADIUS,
  SHADOWS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
  withAlpha,
} from '@/utils/theme';
import useUser from '@/utils/useUser';

type PendingAdRecord = Ad & {
  user?: {
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
  } | null;
};

const QUICK_REJECTION_REASONS = [
  'Misleading or unclear claim',
  'Low quality or broken media',
  'Policy or guideline violation',
  'Invalid destination link',
] as const;

const MIN_REASON_LEN = 3;
const MAX_REASON_LEN = 500;
const VIDEO_URL_PATTERN = /\.(mp4|mov|webm|m3u8)(\?|$)/i;

function isVideoUrl(uri?: string | null): boolean {
  return Boolean(uri && VIDEO_URL_PATTERN.test(uri));
}

function AdminAdReviewContent(): React.ReactElement {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const { isTablet, contentMaxWidth, sheetMaxWidth } = useResponsiveLayout();
  const { colors, statusBarStyle } = useTheme();
  const { data: user, loading: userLoading } = useUser();
  const { showToast } = useToast();

  const canModerate = canModerateAds(user?.role);
  const {
    data,
    isLoading,
    isFetching,
    error,
    refetch,
  } = usePendingAds(canModerate);
  const approveMutation = useApproveAd();
  const rejectMutation = useRejectAd();

  const [pendingAdIds, setPendingAdIds] = useState<Set<string>>(() => new Set());
  const busyRef = useRef<Set<string>>(new Set());
  const [rejectTarget, setRejectTarget] = useState<PendingAdRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);

  const pendingAds = useMemo<PendingAdRecord[]>(
    () => (data?.data ?? []) as PendingAdRecord[],
    [data],
  );

  const setAdBusy = useCallback((adId: string, busy: boolean) => {
    if (busy) busyRef.current.add(adId);
    else busyRef.current.delete(adId);
    setPendingAdIds(new Set(busyRef.current));
  }, []);

  const handleRefresh = useCallback(() => {
    refetch();
  }, [refetch]);

  const handleApprove = useCallback(async (ad: PendingAdRecord) => {
    if (busyRef.current.has(ad.id)) return;
    setAdBusy(ad.id, true);
    triggerHaptic('medium');
    try {
      await approveMutation.mutateAsync(ad.id);
      triggerHaptic('success');
      showToast({ message: `"${ad.title}" approved and live`, type: 'success' });
    } catch (err) {
      triggerHaptic('error');
      showToast({
        message: err instanceof Error ? err.message : 'Failed to approve ad',
        type: 'error',
      });
    } finally {
      setAdBusy(ad.id, false);
    }
  }, [approveMutation, setAdBusy, showToast]);

  const openRejectModal = useCallback((ad: PendingAdRecord) => {
    if (busyRef.current.has(ad.id)) return;
    setRejectTarget(ad);
    setRejectReason('');
    setRejectError(null);
  }, []);

  const closeRejectModal = useCallback(() => {
    if (rejectTarget && busyRef.current.has(rejectTarget.id)) return;
    setRejectTarget(null);
    setRejectReason('');
    setRejectError(null);
  }, [rejectTarget]);

  const handleConfirmReject = useCallback(async () => {
    if (!rejectTarget || busyRef.current.has(rejectTarget.id)) return;
    const trimmed = rejectReason.trim();
    if (trimmed.length < MIN_REASON_LEN || trimmed.length > MAX_REASON_LEN) {
      setRejectError(`Reason must be between ${MIN_REASON_LEN} and ${MAX_REASON_LEN} characters.`);
      return;
    }

    const targetId = rejectTarget.id;
    const targetTitle = rejectTarget.title;
    setRejectError(null);
    setAdBusy(targetId, true);
    triggerHaptic('medium');

    try {
      await rejectMutation.mutateAsync({ adId: targetId, reason: trimmed });
      triggerHaptic('success');
      showToast({ message: `"${targetTitle}" rejected`, type: 'success' });
      setRejectTarget(null);
      setRejectReason('');
    } catch (err) {
      triggerHaptic('error');
      setRejectError(err instanceof Error ? err.message : 'Failed to reject ad');
    } finally {
      setAdBusy(targetId, false);
    }
  }, [rejectTarget, rejectReason, rejectMutation, setAdBusy, showToast]);

  const renderItem = useCallback(({ item }: { item: PendingAdRecord }) => {
    const isBusy = pendingAdIds.has(item.id);
    const rawPreviewUri =
      (item.thumbnailUrl && !isVideoUrl(item.thumbnailUrl) ? item.thumbnailUrl : undefined) ||
      (item.imageUrl && !isVideoUrl(item.imageUrl) ? item.imageUrl : undefined);
    const hasVideo = Boolean(item.videoUrl || isVideoUrl(item.thumbnailUrl));
    const creatorName = [item.user?.firstName, item.user?.lastName].filter(Boolean).join(' ').trim();
    const creatorLabel = creatorName || item.user?.email || 'Advertiser';
    const budget = Number((item as { totalBudget?: number }).totalBudget ?? 0);

    return (
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        {rawPreviewUri ? (
          <View style={styles.mediaWrap}>
            <Image
              source={{ uri: rawPreviewUri }}
              style={styles.media}
              contentFit="cover"
              transition={reduceMotion ? 0 : 180}
              accessibilityLabel={`Preview for ${item.title}`}
            />
            {hasVideo && (
              <View style={[styles.videoBadge, { backgroundColor: withAlpha('#000000', 0.72) }]}>
                <Video size={12} color="#FFFFFF" />
                <Text style={styles.videoBadgeText}>Video</Text>
              </View>
            )}
          </View>
        ) : (
          <View style={[styles.mediaPlaceholder, { backgroundColor: colors.secondary }]}>
            {hasVideo ? (
              <>
                <Video size={28} color={colors.textMuted} strokeWidth={1.5} />
                <Text style={[styles.creatorText, { color: colors.textMuted }]}>Video creative</Text>
              </>
            ) : (
              <Megaphone size={28} color={colors.textMuted} strokeWidth={1.5} />
            )}
          </View>
        )}

        <View style={styles.cardBody}>
          <Text style={[styles.adTitle, { color: colors.text }]} numberOfLines={2}>
            {item.title}
          </Text>
          <Text style={[styles.adDescription, { color: colors.textMuted }]} numberOfLines={3}>
            {item.description}
          </Text>

          <View style={styles.metaRow}>
            {item.type && (
              <View style={[styles.chip, { backgroundColor: withAlpha(colors.primary, 0.1) }]}>
                <Text style={[styles.chipText, { color: colors.primary }]}>{item.type}</Text>
              </View>
            )}
            {item.placement && (
              <View style={[styles.chip, { backgroundColor: colors.secondary }]}>
                <Text style={[styles.chipText, { color: colors.textSecondary }]}>{item.placement}</Text>
              </View>
            )}
            <View style={[styles.chip, { backgroundColor: withAlpha(colors.success, 0.1) }]}>
              <Text style={[styles.chipText, { color: colors.success }]}>
                UGX {Number.isFinite(budget) ? budget.toLocaleString() : '0'}
              </Text>
            </View>
          </View>

          <Text style={[styles.creatorText, { color: colors.textMuted }]} numberOfLines={1}>
            Submitted by {creatorLabel}
            {creatorName && item.user?.email ? ` · ${item.user.email}` : ''}
          </Text>

          <View style={styles.actionsRow}>
            <Pressable
              style={[
                styles.actionButton,
                {
                  borderColor: colors.error,
                  backgroundColor: withAlpha(colors.error, 0.08),
                  opacity: isBusy ? 0.5 : 1,
                },
              ]}
              onPress={() => openRejectModal(item)}
              disabled={isBusy}
              accessibilityRole="button"
              accessibilityLabel={`Reject ad ${item.title}`}
              accessibilityState={{ disabled: isBusy, busy: isBusy }}
            >
              <XCircle size={16} color={colors.error} strokeWidth={1.75} />
              <Text style={[styles.actionText, { color: colors.error }]}>Reject</Text>
            </Pressable>
            <Pressable
              style={[
                styles.actionButton,
                {
                  borderColor: colors.success,
                  backgroundColor: colors.success,
                  opacity: isBusy ? 0.7 : 1,
                },
              ]}
              onPress={() => handleApprove(item)}
              disabled={isBusy}
              accessibilityRole="button"
              accessibilityLabel={`Approve ad ${item.title}`}
              accessibilityState={{ disabled: isBusy, busy: isBusy }}
            >
              {isBusy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <CheckCircle2 size={16} color="#FFFFFF" strokeWidth={1.75} />
                  <Text style={[styles.actionText, { color: '#FFFFFF' }]}>Approve</Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    );
  }, [colors, pendingAdIds, reduceMotion, openRejectModal, handleApprove]);

  if (userLoading) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <StatusBar style={statusBarStyle} />
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!canModerate) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <StatusBar style={statusBarStyle} />
        <ShieldCheck size={40} color={colors.textMuted} strokeWidth={1.5} />
        <Text style={[styles.accessTitle, { color: colors.text }]}>Access Denied</Text>
        <Text style={[styles.accessSubtitle, { color: colors.textMuted }]}>
          Only administrators and moderators can review pending ads.
        </Text>
        <PrimaryButton title="Go Back" onPress={() => router.back()} style={{ marginTop: SPACING.lg }} />
      </View>
    );
  }

  const listContentStyle = [
    styles.listContent,
    { paddingBottom: insets.bottom + SPACING['2xl'] },
    isTablet && { maxWidth: contentMaxWidth, width: '100%' as const, alignSelf: 'center' as const },
  ];

  const isRejectBusy = rejectTarget ? pendingAdIds.has(rejectTarget.id) : false;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar style={statusBarStyle} />
      <View
        style={[
          styles.header,
          { paddingTop: insets.top + SPACING.md, borderBottomColor: colors.border },
          isTablet && { maxWidth: contentMaxWidth, width: '100%', alignSelf: 'center' },
        ]}
      >
        <Pressable
          style={[styles.iconButton, { backgroundColor: colors.secondary }]}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={8}
        >
          <ArrowLeft size={ICON_SIZE.base} color={colors.text} strokeWidth={1.5} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Review Pending Ads</Text>
        <Pressable
          style={[styles.iconButton, { backgroundColor: colors.secondary }]}
          onPress={handleRefresh}
          accessibilityRole="button"
          accessibilityLabel="Refresh pending ads"
          hitSlop={8}
        >
          <RefreshCcw size={ICON_SIZE.base} color={isFetching ? colors.primary : colors.text} strokeWidth={1.5} />
        </Pressable>
      </View>

      {isLoading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <AlertCircle size={36} color={colors.error} strokeWidth={1.5} />
          <Text style={[styles.accessTitle, { color: colors.text }]}>Failed to load ads</Text>
          <Text style={[styles.accessSubtitle, { color: colors.textMuted }]}>
            {error instanceof Error ? error.message : 'Please try again.'}
          </Text>
          <PrimaryButton
            title="Retry"
            onPress={handleRefresh}
            style={{ marginTop: SPACING.lg }}
            accessibilityLabel="Retry loading pending ads"
          />
        </View>
      ) : (
        <FlatList
          data={pendingAds}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={listContentStyle}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isFetching && !isLoading}
              onRefresh={handleRefresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <CheckCircle2 size={44} color={colors.success} strokeWidth={1.5} />
              <Text style={[styles.accessTitle, { color: colors.text }]}>All caught up</Text>
              <Text style={[styles.accessSubtitle, { color: colors.textMuted }]}>
                No pending ads to review right now.
              </Text>
            </View>
          }
        />
      )}

      <Modal
        visible={Boolean(rejectTarget)}
        transparent
        animationType="none"
        onRequestClose={closeRejectModal}
        statusBarTranslucent
        navigationBarTranslucent
        accessibilityViewIsModal
      >
        <KeyboardAvoidingView
          style={styles.modalRoot}
          behavior="padding"
          keyboardVerticalOffset={0}
        >
          <Animated.View
            entering={reduceMotion ? undefined : FadeIn.duration(180)}
            exiting={reduceMotion ? undefined : FadeOut.duration(140)}
            style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha('#000000', 0.45) }]}
          >
            <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={closeRejectModal} />
          </Animated.View>

          <Animated.View
            entering={reduceMotion ? undefined : SlideInDown.springify().damping(22).stiffness(220)}
            exiting={reduceMotion ? undefined : SlideOutDown.duration(160)}
            style={[
              styles.modalSheet,
              isTablet && { maxWidth: sheetMaxWidth, alignSelf: 'center', width: '100%' },
              {
                backgroundColor: colors.card,
                paddingBottom: Math.max(SPACING.lg, insets.bottom + SPACING.sm),
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Reject Ad</Text>
              <Pressable
                style={[styles.iconButton, { backgroundColor: colors.secondary }]}
                onPress={closeRejectModal}
                disabled={isRejectBusy}
                accessibilityRole="button"
                accessibilityLabel="Close reject dialog"
                hitSlop={8}
              >
                <X size={18} color={colors.text} />
              </Pressable>
            </View>

            {rejectTarget && (
              <Text style={[styles.modalSubtitle, { color: colors.textMuted }]} numberOfLines={2}>
                {rejectTarget.title}
              </Text>
            )}

            <View style={styles.reasonChips}>
              {QUICK_REJECTION_REASONS.map((preset) => {
                const selected = rejectReason === preset;
                return (
                  <Pressable
                    key={preset}
                    style={[
                      styles.reasonChip,
                      {
                        borderColor: selected ? colors.error : colors.border,
                        backgroundColor: selected ? withAlpha(colors.error, 0.1) : colors.secondary,
                      },
                    ]}
                    onPress={() => {
                      setRejectReason(preset);
                      setRejectError(null);
                    }}
                    disabled={isRejectBusy}
                    accessibilityRole="button"
                    accessibilityLabel={`Use rejection reason: ${preset}`}
                  >
                    <Text
                      style={[
                        styles.reasonChipText,
                        { color: selected ? colors.error : colors.text },
                      ]}
                    >
                      {preset}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              style={[
                styles.reasonInput,
                {
                  color: colors.text,
                  borderColor: rejectError ? colors.error : colors.border,
                  backgroundColor: colors.background,
                },
              ]}
              placeholder="Explain why this ad was rejected (3–500 characters)"
              placeholderTextColor={colors.textMuted}
              value={rejectReason}
              onChangeText={(text) => {
                setRejectReason(text);
                if (rejectError) setRejectError(null);
              }}
              editable={!isRejectBusy}
              multiline
              maxLength={MAX_REASON_LEN}
              textAlignVertical="top"
              accessibilityLabel="Rejection reason"
            />

            {rejectError && (
              <View style={styles.errorRow} accessibilityRole="alert" accessibilityLiveRegion="assertive">
                <AlertCircle size={14} color={colors.error} />
                <Text style={[styles.errorText, { color: colors.error }]}>{rejectError}</Text>
              </View>
            )}

            <PrimaryButton
              title={isRejectBusy ? 'Rejecting...' : 'Confirm Rejection'}
              variant="danger"
              onPress={handleConfirmReject}
              loading={isRejectBusy}
              disabled={isRejectBusy}
              accessibilityState={{ disabled: isRejectBusy, busy: isRejectBusy }}
            />
          </Animated.View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

export default function AdminAdReviewScreen(): React.ReactElement {
  return (
    <ErrorBoundary screenName="AdminAdReview">
      <AdminAdReviewContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING['2xl'],
    gap: SPACING.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.md,
    borderBottomWidth: BORDER_WIDTH.thin,
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
  },
  iconButton: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    padding: SPACING.lg,
    gap: SPACING.md,
    flexGrow: 1,
  },
  card: {
    borderRadius: RADIUS.lg,
    borderWidth: BORDER_WIDTH.thin,
    overflow: 'hidden',
    ...SHADOWS.sm,
  },
  mediaWrap: {
    width: '100%',
    height: 170,
    position: 'relative',
  },
  media: {
    width: '100%',
    height: '100%',
  },
  mediaPlaceholder: {
    width: '100%',
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoBadge: {
    position: 'absolute',
    top: SPACING.sm,
    right: SPACING.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  videoBadgeText: {
    color: '#FFFFFF',
    fontSize: TYPOGRAPHY.fontSize.xs,
    fontFamily: TYPOGRAPHY.fontFamily.medium,
  },
  cardBody: {
    padding: SPACING.base,
    gap: SPACING.sm,
  },
  adTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  adDescription: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    lineHeight: TYPOGRAPHY.fontSize.sm * 1.45,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  chip: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  chipText: {
    fontSize: TYPOGRAPHY.fontSize.xs,
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    textTransform: 'capitalize',
  },
  creatorText: {
    fontSize: TYPOGRAPHY.fontSize.xs,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  actionButton: {
    flex: 1,
    minHeight: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.thin,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
  },
  actionText: {
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontFamily: TYPOGRAPHY.fontFamily.bold,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING['3xl'],
    gap: SPACING.sm,
  },
  accessTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xl,
    marginTop: SPACING.xs,
  },
  accessSubtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
    textAlign: 'center',
    lineHeight: TYPOGRAPHY.fontSize.base * 1.45,
  },
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
    padding: SPACING.lg,
    gap: SPACING.md,
    ...SHADOWS.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xl,
  },
  modalSubtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  reasonChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  reasonChip: {
    minHeight: 36,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.full,
    borderWidth: BORDER_WIDTH.thin,
    justifyContent: 'center',
  },
  reasonChipText: {
    fontSize: TYPOGRAPHY.fontSize.xs,
    fontFamily: TYPOGRAPHY.fontFamily.medium,
  },
  reasonInput: {
    minHeight: 96,
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  errorText: {
    fontSize: TYPOGRAPHY.fontSize.xs,
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    flex: 1,
  },
});
