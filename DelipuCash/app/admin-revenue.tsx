import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { router, type Href } from 'expo-router';
import {
  ArrowLeft,
  ShieldAlert,
  TrendingUp,
  Wallet,
  Users,
  AlertCircle,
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
import { useAuthStore } from '@/utils/auth/store';
import { canManagePlatformConfig } from '@/utils/permissions';
import { useAdminRevenueCollections } from '@/services/billingHooks';
import type { AdminRevenueParams } from '@/services/billingApi';
import { formatDate } from '@/services/api';

const PERIODS: { value: NonNullable<AdminRevenueParams['period']>; label: string }[] = [
  { value: '7d', label: '7D' },
  { value: '30d', label: '30D' },
  { value: '90d', label: '90D' },
  { value: 'all', label: 'All' },
];

const PROVIDERS: { value: NonNullable<AdminRevenueParams['provider']>; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'GOOGLE_PLAY', label: 'Google Play' },
  { value: 'MTN', label: 'MTN' },
  { value: 'AIRTEL', label: 'Airtel' },
];

function providerDisplay(provider: string): string {
  if (provider === 'GOOGLE_PLAY') return 'Google Play';
  if (provider === 'APP_STORE') return 'App Store';
  if (provider === 'MTN') return 'MTN MoMo';
  if (provider === 'AIRTEL') return 'Airtel Money';
  return provider;
}

function formatUgx(amount: number): string {
  return `UGX ${Math.round(amount).toLocaleString()}`;
}

export default function AdminRevenueScreen() {
  const { colors, isDark } = useTheme();
  const userRole = useAuthStore((s) => s.auth?.user?.role);
  const isStrictAdmin = canManagePlatformConfig(userRole);

  const [period, setPeriod] = useState<NonNullable<AdminRevenueParams['period']>>('30d');
  const [provider, setProvider] = useState<NonNullable<AdminRevenueParams['provider']>>('ALL');
  const [page, setPage] = useState(1);

  const params = useMemo<AdminRevenueParams>(
    () => ({ period, provider, page, limit: 20 }),
    [period, provider, page],
  );

  const { data, isLoading, isError, refetch, isFetching } = useAdminRevenueCollections(
    params,
    isStrictAdmin,
  );

  const handleBack = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/profile-new' as Href);
    }
  };

  if (!isStrictAdmin) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <View style={styles.header}>
          <Pressable
            onPress={handleBack}
            style={[styles.backButton, { backgroundColor: withAlpha(colors.text, 0.08) }]}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <ArrowLeft size={20} color={colors.text} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: colors.text }]}>Revenue Collections</Text>
          <View style={styles.headerSpacer} />
        </View>
        <View style={styles.restrictedWrap}>
          <ShieldAlert size={40} color={colors.error} />
          <Text style={[styles.restrictedTitle, { color: colors.text }]}>Access Restricted</Text>
          <Text style={[styles.restrictedSub, { color: colors.textMuted }]}>
            Only platform administrators can view revenue collections and billing analytics.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const summary = data?.summary;
  const activeSubs = data?.activeSubscribers;
  const featureTotal = (data?.byFeature ?? []).reduce((acc, f) => acc + f.grossUGX, 0);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      <View style={styles.header}>
        <Pressable
          onPress={handleBack}
          style={[styles.backButton, { backgroundColor: withAlpha(colors.text, 0.08) }]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={20} color={colors.text} />
        </Pressable>
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.heading}
          style={[styles.headerTitle, { color: colors.text }]}
        >
          Revenue Collections
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isFetching && !isLoading}
            onRefresh={() => {
              refetch().catch(() => {});
            }}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {PERIODS.map((item) => {
            const active = period === item.value;
            return (
              <Pressable
                key={item.value}
                onPress={() => {
                  setPeriod(item.value);
                  setPage(1);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.primary : colors.card,
                    borderColor: active ? colors.primary : withAlpha(colors.border, 0.5),
                  },
                ]}
              >
                <Text style={[styles.chipText, { color: active ? colors.primaryText : colors.text }]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {PROVIDERS.map((item) => {
            const active = provider === item.value;
            return (
              <Pressable
                key={item.value}
                onPress={() => {
                  setProvider(item.value);
                  setPage(1);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? withAlpha(colors.primary, 0.16) : colors.card,
                    borderColor: active ? colors.primary : withAlpha(colors.border, 0.5),
                  },
                ]}
              >
                <Text style={[styles.chipText, { color: active ? colors.primaryAccent : colors.text }]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {isLoading ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : isError || !summary ? (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: withAlpha(colors.error, 0.35) }]}>
            <Text style={[styles.errorText, { color: colors.error }]}>
              Failed to load revenue collections.
            </Text>
            <Pressable
              onPress={() => {
                refetch().catch(() => {});
              }}
              accessibilityRole="button"
              style={styles.retryBtn}
            >
              <Text style={[styles.retryText, { color: colors.primaryAccent }]}>Retry</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={styles.kpiGrid}>
              <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: withAlpha(colors.border, 0.4) }]}>
                <TrendingUp size={18} color={colors.success} />
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>Gross Revenue</Text>
                <Text style={[styles.kpiValue, { color: colors.text }]}>{formatUgx(summary.grossRevenueUGX)}</Text>
                <Text style={[styles.kpiSub, { color: colors.textSecondary }]}>
                  {summary.successfulCount} successful
                </Text>
              </View>

              <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: withAlpha(colors.border, 0.4) }]}>
                <Wallet size={18} color={colors.primary} />
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>Net Revenue (est.)</Text>
                <Text style={[styles.kpiValue, { color: colors.text }]}>{formatUgx(summary.netRevenueUGX)}</Text>
                <Text style={[styles.kpiSub, { color: colors.textSecondary }]}>
                  Est. store fee {formatUgx(summary.estimatedStoreFeesUGX)}
                </Text>
              </View>

              <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: withAlpha(colors.border, 0.4) }]}>
                <Users size={18} color={colors.info} />
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>Active Subscribers</Text>
                <Text style={[styles.kpiValue, { color: colors.text }]}>{activeSubs?.total ?? 0}</Text>
                <Text style={[styles.kpiSub, { color: colors.textSecondary }]}>
                  Survey {activeSubs?.survey ?? 0} • Video {activeSubs?.video ?? 0}
                </Text>
              </View>

              <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: withAlpha(colors.border, 0.4) }]}>
                <AlertCircle size={18} color={colors.error} />
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>Failed / Refunded</Text>
                <Text style={[styles.kpiValue, { color: colors.text }]}>{summary.failedOrRefundedCount}</Text>
                <Text style={[styles.kpiSub, { color: colors.textSecondary }]}>
                  {formatUgx(summary.failedOrRefundedAmountUGX)}
                </Text>
              </View>
            </View>

            <View style={[styles.card, { backgroundColor: colors.card, borderColor: withAlpha(colors.border, 0.4) }]}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Channel Breakdown</Text>
              {(data.byProvider ?? []).length === 0 ? (
                <Text style={[styles.emptyText, { color: colors.textMuted }]}>No successful collections in this range.</Text>
              ) : (
                data.byProvider.map((row) => (
                  <View key={row.provider} style={[styles.breakdownRow, { borderBottomColor: withAlpha(colors.border, 0.25) }]}>
                    <View>
                      <Text style={[styles.rowTitle, { color: colors.text }]}>
                        {providerDisplay(row.provider)}
                      </Text>
                      <Text style={[styles.rowSub, { color: colors.textMuted }]}>
                        {row.count} payments{row.estimatedFeeUGX > 0 ? ` • Fee ${formatUgx(row.estimatedFeeUGX)}` : ''}
                      </Text>
                    </View>
                    <View style={styles.rowRight}>
                      <Text style={[styles.rowAmount, { color: colors.text }]}>{formatUgx(row.grossUGX)}</Text>
                      <Text style={[styles.rowSub, { color: colors.success }]}>Net {formatUgx(row.netUGX)}</Text>
                    </View>
                  </View>
                ))
              )}
            </View>

            <View style={[styles.card, { backgroundColor: colors.card, borderColor: withAlpha(colors.border, 0.4) }]}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Feature Split</Text>
              {(data.byFeature ?? []).length === 0 ? (
                <Text style={[styles.emptyText, { color: colors.textMuted }]}>No feature breakdown in this range.</Text>
              ) : (
                (data.byFeature ?? []).map((item) => {
                  const pct = featureTotal > 0 ? Math.round((item.grossUGX / featureTotal) * 100) : 0;
                  const barColor = item.featureType === 'VIDEO' ? colors.warning : colors.primary;
                  return (
                    <View key={item.featureType} style={styles.featureRow}>
                      <View style={styles.featureMeta}>
                        <Text style={[styles.rowTitle, { color: colors.text }]}>
                          {item.featureType === 'VIDEO' ? 'Video Premium' : 'Survey Premium'}
                        </Text>
                        <Text style={[styles.rowSub, { color: colors.textMuted }]}>
                          {formatUgx(item.grossUGX)} ({pct}%)
                        </Text>
                      </View>
                      <View style={[styles.barTrack, { backgroundColor: withAlpha(colors.text, 0.08) }]}>
                        <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: barColor }]} />
                      </View>
                    </View>
                  );
                })
              )}
            </View>

            <View style={[styles.card, { backgroundColor: colors.card, borderColor: withAlpha(colors.border, 0.4) }]}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Recent Collections</Text>
              {data.recentCollections.length === 0 ? (
                <Text style={[styles.emptyText, { color: colors.textMuted }]}>No collections match these filters.</Text>
              ) : (
                data.recentCollections.map((row) => {
                  const statusColor =
                    row.status === 'SUCCESSFUL'
                      ? colors.success
                      : row.status === 'FAILED'
                        ? colors.error
                        : colors.warning;
                  return (
                    <View key={row.id} style={[styles.breakdownRow, { borderBottomColor: withAlpha(colors.border, 0.25) }]}>
                      <View style={styles.collectionLeft}>
                        <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
                          {row.user?.firstName} {row.user?.lastName}
                        </Text>
                        <Text style={[styles.rowSub, { color: colors.textMuted }]} numberOfLines={1}>
                          {providerDisplay(row.provider)} • {row.featureType} {row.subscriptionType} • {formatDate(row.createdAt)}
                        </Text>
                      </View>
                      <View style={styles.rowRight}>
                        <Text style={[styles.rowAmount, { color: colors.text }]}>{formatUgx(row.amount)}</Text>
                        <Text style={[styles.statusTag, { color: statusColor }]}>{row.status}</Text>
                      </View>
                    </View>
                  );
                })
              )}

              {(data.pagination.totalPages > 1 || page > 1) && (
                <View style={styles.paginationRow}>
                  <Pressable
                    onPress={() => setPage((p) => Math.max(1, Math.min(p - 1, data.pagination.totalPages)))}
                    disabled={page <= 1}
                    accessibilityRole="button"
                    style={[styles.pageBtn, { opacity: page <= 1 ? 0.4 : 1, borderColor: withAlpha(colors.border, 0.5) }]}
                  >
                    <Text style={[styles.pageBtnText, { color: colors.text }]}>Prev</Text>
                  </Pressable>
                  <Text style={[styles.rowSub, { color: colors.textMuted }]}>
                    Page {data.pagination.page} of {data.pagination.totalPages}
                  </Text>
                  <Pressable
                    onPress={() => setPage((p) => Math.min(data.pagination.totalPages, p + 1))}
                    disabled={!data.pagination.hasMore}
                    accessibilityRole="button"
                    style={[styles.pageBtn, { opacity: !data.pagination.hasMore ? 0.4 : 1, borderColor: withAlpha(colors.border, 0.5) }]}
                  >
                    <Text style={[styles.pageBtnText, { color: colors.text }]}>Next</Text>
                  </Pressable>
                </View>
              )}
            </View>
          </>
        )}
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
  headerSpacer: { width: COMPONENT_SIZE.touchTarget },
  restrictedWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xl,
    gap: SPACING.sm,
  },
  restrictedTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
  },
  restrictedSub: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    textAlign: 'center',
  },
  scroll: { flex: 1 },
  scrollContent: {
    paddingHorizontal: SPACING.md,
    paddingBottom: SPACING['2xl'],
    gap: SPACING.sm,
  },
  chipRow: {
    gap: SPACING.xs,
    paddingVertical: SPACING.xs / 2,
  },
  chip: {
    minHeight: COMPONENT_SIZE.touchTarget - 4,
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.full,
    borderWidth: BORDER_WIDTH.thin,
  },
  chipText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
  loadingWrap: {
    paddingVertical: SPACING['2xl'],
    alignItems: 'center',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  kpiCard: {
    width: '48%',
    flexGrow: 1,
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    gap: 4,
  },
  kpiLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    marginTop: 4,
  },
  kpiValue: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
    fontVariant: ['tabular-nums'],
  },
  kpiSub: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: 11,
  },
  card: {
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  sectionTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  breakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SPACING.xs + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  collectionLeft: { flex: 1, paddingRight: SPACING.sm },
  rowTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  rowSub: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
  rowRight: { alignItems: 'flex-end' },
  rowAmount: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontVariant: ['tabular-nums'],
  },
  statusTag: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: 10,
    marginTop: 2,
  },
  featureRow: { gap: 4 },
  featureMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  barTrack: {
    height: 8,
    borderRadius: RADIUS.full,
    overflow: 'hidden',
  },
  barFill: {
    height: 8,
    borderRadius: RADIUS.full,
  },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: SPACING.sm,
  },
  pageBtn: {
    minHeight: COMPONENT_SIZE.touchTarget,
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.thin,
  },
  pageBtnText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    textAlign: 'center',
  },
  retryBtn: {
    alignSelf: 'center',
    minHeight: COMPONENT_SIZE.touchTarget,
    justifyContent: 'center',
    paddingHorizontal: SPACING.lg,
  },
  retryText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  emptyText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    paddingVertical: SPACING.sm,
  },
});
