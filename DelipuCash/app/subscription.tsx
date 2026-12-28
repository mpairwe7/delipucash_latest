import React, { useCallback, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  RefreshControl,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { router, type Href } from 'expo-router';
import {
  ArrowLeft,
  Crown,
  CheckCircle,
  AlertTriangle,
  ExternalLink,
  RefreshCw,
  FileText,
  Upload,
  Wifi,
  Camera,
  BarChart3,
  Shield,
  Receipt,
} from 'lucide-react-native';
import * as Haptics from '@/utils/haptics';
import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  BORDER_WIDTH,
  COMPONENT_SIZE,
  withAlpha,
} from '@/utils/theme';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';
import {
  InlinePremiumSection,
  type InlinePremiumSectionRef,
} from '@/components/payment';
import {
  useSurveyPremium,
  useVideoPremium,
  useBillingIssueDetection,
  useRestorePurchases,
} from '@/services/purchasesHooks';
import { useBillingStatus, useSyncBilling } from '@/services/billingHooks';
import { formatDate } from '@/services/api';
import { openManageSubscriptions } from '@/utils/billingConfig';
import { useAuthStore } from '@/utils/auth/store';

function formatSourceLabel(source: string): string {
  if (source === 'GOOGLE_PLAY') return 'Google Play';
  if (source === 'MOBILE_MONEY') return 'Mobile Money';
  if (source === 'ADMIN') return 'Admin Access';
  return 'Free Plan';
}

function formatProviderLabel(provider: string): string {
  if (provider === 'GOOGLE_PLAY') return 'Google Play';
  if (provider === 'APP_STORE') return 'App Store';
  if (provider === 'MTN') return 'MTN MoMo';
  if (provider === 'AIRTEL') return 'Airtel Money';
  return provider;
}

interface StatusCardProps {
  title: string;
  isPremium: boolean;
  source: string;
  remainingDays: number;
  planType: string | null;
  expirationDate: string | null;
  accentColor: string;
  onUpgradePress: () => void;
  colors: ReturnType<typeof useTheme>['colors'];
}

function SubscriptionStatusCard({
  title,
  isPremium,
  source,
  remainingDays,
  planType,
  expirationDate,
  accentColor,
  onUpgradePress,
  colors,
}: StatusCardProps) {
  const isPlay = source === 'GOOGLE_PLAY';

  return (
    <View
      style={[
        styles.statusCard,
        {
          backgroundColor: colors.card,
          borderColor: isPremium ? withAlpha(colors.success, 0.35) : withAlpha(colors.border, 0.5),
        },
      ]}
    >
      <View style={styles.statusHeader}>
        <View style={[styles.statusIconWrap, { backgroundColor: withAlpha(accentColor, 0.14) }]}>
          {isPremium ? (
            <CheckCircle size={20} color={colors.success} />
          ) : (
            <Crown size={20} color={accentColor} />
          )}
        </View>
        <View style={styles.statusHeaderText}>
          <Text style={[styles.statusTitle, { color: colors.text }]}>{title}</Text>
          <Text style={[styles.statusMeta, { color: colors.textMuted }]}>
            {isPremium
              ? source === 'ADMIN'
                ? 'Included with your role'
                : `${planType ? `${planType.replace(/_/g, ' ')} • ` : ''}${remainingDays} ${remainingDays === 1 ? 'day' : 'days'} remaining`
              : 'Not subscribed'}
          </Text>
        </View>
        <View
          style={[
            styles.pill,
            {
              backgroundColor: isPremium
                ? withAlpha(colors.success, 0.14)
                : withAlpha(colors.text, 0.08),
            },
          ]}
        >
          <Text
            style={[
              styles.pillText,
              { color: isPremium ? colors.success : colors.textMuted },
            ]}
          >
            {isPremium ? formatSourceLabel(source) : 'Inactive'}
          </Text>
        </View>
      </View>

      {isPremium && expirationDate && source !== 'ADMIN' && (
        <Text style={[styles.expiryText, { color: colors.textSecondary }]}>
          {isPlay ? 'Renews / expires ' : 'Expires '}
          {formatDate(expirationDate)}
        </Text>
      )}

      <View style={styles.statusActions}>
        {isPlay ? (
          <Pressable
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              openManageSubscriptions().catch(() => {});
            }}
            accessibilityRole="button"
            accessibilityLabel={`Manage ${title} in Google Play`}
            style={[styles.secondaryAction, { borderColor: withAlpha(colors.primary, 0.35) }]}
          >
            <ExternalLink size={14} color={colors.primaryAccent} />
            <Text style={[styles.secondaryActionText, { color: colors.primaryAccent }]}>
              Manage in Google Play
            </Text>
          </Pressable>
        ) : (
          !isPremium && (
            <Pressable
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onUpgradePress();
              }}
              accessibilityRole="button"
              accessibilityLabel={`View plans for ${title}`}
              style={[styles.secondaryAction, { borderColor: withAlpha(accentColor, 0.45) }]}
            >
              <Text style={[styles.secondaryActionText, { color: accentColor }]}>
                View Plans
              </Text>
            </Pressable>
          )
        )}
      </View>
    </View>
  );
}

export default function SubscriptionScreen() {
  const { colors, isDark } = useTheme();
  const isAuthenticated = useAuthStore((s) => Boolean(s.auth?.token));
  const surveyPremium = useSurveyPremium();
  const videoPremium = useVideoPremium();
  const { billingIssue } = useBillingIssueDetection();
  const {
    data: billingStatus,
    isLoading: billingLoading,
    isError: billingError,
    refetch: refetchBillingStatus,
  } = useBillingStatus(isAuthenticated);
  const { mutateAsync: syncNow } = useSyncBilling();
  const { mutate: restorePurchases, isPending: isRestoring } = useRestorePurchases();

  const surveySectionRef = useRef<InlinePremiumSectionRef>(null);
  const videoSectionRef = useRef<InlinePremiumSectionRef>(null);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.allSettled([
        surveyPremium.isLoading ? Promise.resolve() : refetchBillingStatus(),
        isAuthenticated ? syncNow(undefined) : Promise.resolve(),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [surveyPremium.isLoading, refetchBillingStatus, isAuthenticated, syncNow]);

  const handleRestore = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    restorePurchases(undefined, {
      onSuccess: () => {
        Alert.alert('Purchases Restored', 'Your store subscriptions have been refreshed.');
        refetchBillingStatus().catch(() => {});
      },
      onError: (err) => {
        Alert.alert(
          'Restore Failed',
          err instanceof Error ? err.message : 'Unable to restore purchases right now.',
        );
      },
    });
  }, [restorePurchases, refetchBillingStatus]);

  const recentPayments = billingStatus?.recentPayments ?? [];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      <View style={styles.header}>
        <Pressable
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace('/(tabs)/profile-new' as Href);
            }
          }}
          style={[styles.backButton, { backgroundColor: withAlpha(colors.text, 0.08) }]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={8}
        >
          <ArrowLeft size={20} color={colors.text} strokeWidth={2} />
        </Pressable>
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.heading}
          style={[styles.headerTitle, { color: colors.text }]}
        >
          Subscriptions & Billing
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        {billingIssue && (
          <View
            style={[
              styles.issueBanner,
              {
                backgroundColor: withAlpha(colors.warning, 0.12),
                borderColor: withAlpha(colors.warning, 0.35),
              },
            ]}
          >
            <AlertTriangle size={18} color={colors.warning} />
            <View style={styles.issueTextWrap}>
              <Text style={[styles.issueTitle, { color: colors.warning }]}>
                Payment Attention Needed
              </Text>
              <Text style={[styles.issueMessage, { color: colors.text }]}>
                {billingIssue.message}
              </Text>
            </View>
            {billingIssue.source === 'GOOGLE_PLAY' && (
              <Pressable
                onPress={() => {
                  openManageSubscriptions().catch(() => {});
                }}
                accessibilityRole="button"
                accessibilityLabel="Update payment method in Google Play"
                style={[styles.issueBtn, { backgroundColor: colors.warning }]}
              >
                <Text style={[styles.issueBtnText, { color: colors.background }]}>
                  Fix Now
                </Text>
              </Pressable>
            )}
          </View>
        )}

        <View style={styles.cardsSection}>
          <SubscriptionStatusCard
            title="Survey Premium"
            isPremium={surveyPremium.isPremium}
            source={surveyPremium.source}
            remainingDays={surveyPremium.remainingDays}
            planType={surveyPremium.planType}
            expirationDate={surveyPremium.expirationDate}
            accentColor={colors.primary}
            onUpgradePress={() => surveySectionRef.current?.expand()}
            colors={colors}
          />
          <SubscriptionStatusCard
            title="Video Premium"
            isPremium={videoPremium.isPremium}
            source={videoPremium.source}
            remainingDays={videoPremium.remainingDays}
            planType={videoPremium.planType}
            expirationDate={videoPremium.expirationDate}
            accentColor={colors.warning}
            onUpgradePress={() => videoSectionRef.current?.expand()}
            colors={colors}
          />
        </View>

        <InlinePremiumSection
          ref={surveySectionRef}
          featureType="SURVEY"
          title="Survey Premium"
          accentColor={colors.primary}
          hideRestoreButton
          features={[
            { icon: FileText, text: 'Create unlimited surveys' },
            { icon: BarChart3, text: 'Advanced analytics and data export' },
            { icon: Shield, text: 'Priority support and ad-free experience' },
          ]}
          onPurchaseComplete={() => {
            refetchBillingStatus().catch(() => {});
          }}
        />

        <InlinePremiumSection
          ref={videoSectionRef}
          featureType="VIDEO"
          title="Video Premium"
          accentColor={colors.warning}
          hideRestoreButton
          features={[
            { icon: Upload, text: 'Upload videos up to 500 MB' },
            { icon: Wifi, text: 'Livestream up to 2 hours' },
            { icon: Camera, text: 'Record videos up to 30 minutes' },
          ]}
          onPurchaseComplete={() => {
            refetchBillingStatus().catch(() => {});
          }}
        />

        <View style={styles.utilityRow}>
          <Pressable
            onPress={handleRestore}
            disabled={isRestoring}
            accessibilityRole="button"
            accessibilityLabel="Restore previous store purchases"
            style={[
              styles.utilityBtn,
              {
                backgroundColor: colors.card,
                borderColor: withAlpha(colors.border, 0.5),
              },
            ]}
          >
            <RefreshCw size={16} color={colors.primaryAccent} />
            <Text style={[styles.utilityBtnText, { color: colors.text }]}>
              {isRestoring ? 'Restoring...' : 'Restore Purchases'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              openManageSubscriptions().catch(() => {});
            }}
            accessibilityRole="button"
            accessibilityLabel="Manage subscriptions in Google Play"
            style={[
              styles.utilityBtn,
              {
                backgroundColor: colors.card,
                borderColor: withAlpha(colors.border, 0.5),
              },
            ]}
          >
            <ExternalLink size={16} color={colors.primaryAccent} />
            <Text style={[styles.utilityBtnText, { color: colors.text }]}>
              Google Play
            </Text>
          </Pressable>
        </View>

        <View style={styles.receiptsSection}>
          <View style={styles.receiptsHeader}>
            <Receipt size={16} color={colors.textMuted} />
            <Text style={[styles.receiptsTitle, { color: colors.text }]}>
              Recent Billing Receipts
            </Text>
          </View>

          {billingLoading ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: colors.card, borderColor: withAlpha(colors.border, 0.4) },
              ]}
            >
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                Loading billing receipts...
              </Text>
            </View>
          ) : billingError ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: colors.card, borderColor: withAlpha(colors.error, 0.35) },
              ]}
            >
              <Text style={[styles.emptyText, { color: colors.error }]}>
                Could not load billing receipts.
              </Text>
              <Pressable
                onPress={() => {
                  refetchBillingStatus().catch(() => {});
                }}
                accessibilityRole="button"
                accessibilityLabel="Retry loading billing receipts"
                style={[styles.secondaryAction, { marginTop: SPACING.sm, borderColor: withAlpha(colors.primary, 0.35) }]}
              >
                <Text style={[styles.secondaryActionText, { color: colors.primaryAccent }]}>
                  Retry
                </Text>
              </Pressable>
            </View>
          ) : recentPayments.length === 0 ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: colors.card, borderColor: withAlpha(colors.border, 0.4) },
              ]}
            >
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                No subscription receipts yet.
              </Text>
            </View>
          ) : (
            recentPayments.map((item) => {
              const statusColor =
                item.status === 'SUCCESSFUL'
                  ? colors.success
                  : item.status === 'FAILED'
                    ? colors.error
                    : colors.warning;
              return (
                <View
                  key={item.id}
                  style={[
                    styles.receiptRow,
                    { backgroundColor: colors.card, borderColor: withAlpha(colors.border, 0.4) },
                  ]}
                >
                  <View style={styles.receiptInfo}>
                    <Text style={[styles.receiptTitle, { color: colors.text }]}>
                      {item.featureType === 'VIDEO' ? 'Video Premium' : 'Survey Premium'} •{' '}
                      {item.subscriptionType.replace(/_/g, ' ')}
                    </Text>
                    <Text style={[styles.receiptSub, { color: colors.textMuted }]}>
                      {formatProviderLabel(item.provider)} • {formatDate(item.createdAt)}
                    </Text>
                  </View>
                  <View style={styles.receiptRight}>
                    <Text style={[styles.receiptAmount, { color: colors.text }]}>
                      UGX {Math.round(item.amount).toLocaleString()}
                    </Text>
                    <Text style={[styles.receiptStatus, { color: statusColor }]}>
                      {item.status}
                    </Text>
                  </View>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  backButton: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    borderRadius: COMPONENT_SIZE.touchTarget / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
  },
  headerSpacer: {
    width: COMPONENT_SIZE.touchTarget,
  },
  scroll: { flex: 1 },
  scrollContent: {
    paddingBottom: SPACING['2xl'],
  },
  issueBanner: {
    marginHorizontal: SPACING.md,
    marginBottom: SPACING.md,
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  issueTextWrap: { flex: 1 },
  issueTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  issueMessage: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    marginTop: 2,
  },
  issueBtn: {
    minHeight: COMPONENT_SIZE.touchTarget,
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.md,
  },
  issueBtnText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
  cardsSection: {
    paddingHorizontal: SPACING.md,
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  statusCard: {
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
  },
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  statusIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusHeaderText: { flex: 1 },
  statusTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  statusMeta: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    marginTop: 2,
  },
  pill: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.full,
  },
  pillText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
  expiryText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    marginTop: SPACING.sm,
  },
  statusActions: {
    marginTop: SPACING.sm,
    flexDirection: 'row',
  },
  secondaryAction: {
    minHeight: COMPONENT_SIZE.touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.thin,
  },
  secondaryActionText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  utilityRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.lg,
  },
  utilityBtn: {
    flex: 1,
    minHeight: COMPONENT_SIZE.touchTarget,
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
  },
  utilityBtnText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  receiptsSection: {
    paddingHorizontal: SPACING.md,
    gap: SPACING.sm,
  },
  receiptsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginBottom: SPACING.xs,
  },
  receiptsTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  emptyCard: {
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.md,
    padding: SPACING.lg,
    alignItems: 'center',
  },
  emptyText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  receiptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
  },
  receiptInfo: { flex: 1, paddingRight: SPACING.sm },
  receiptTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  receiptSub: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    marginTop: 2,
  },
  receiptRight: { alignItems: 'flex-end' },
  receiptAmount: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontVariant: ['tabular-nums'],
  },
  receiptStatus: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: 10,
    marginTop: 2,
  },
});
