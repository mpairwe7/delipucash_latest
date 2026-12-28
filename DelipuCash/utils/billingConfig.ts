import { Linking, Platform } from 'react-native';

export const PLAY_STORE_PACKAGE_NAME = 'com.arolainc.DelipuCash';
export const GOOGLE_PLAY_MANAGE_SUBSCRIPTIONS_URL = `https://play.google.com/store/account/subscriptions?package=${PLAY_STORE_PACKAGE_NAME}`;
export const APPLE_MANAGE_SUBSCRIPTIONS_URL = 'https://apps.apple.com/account/subscriptions';

export function isDirectMoMoEnabled(): boolean {
  if (Platform.OS === 'web') return true;
  return process.env.EXPO_PUBLIC_ENABLE_DIRECT_MOMO === 'true';
}

export function getManageSubscriptionsUrl(productId?: string | null): string {
  if (Platform.OS === 'ios') {
    return APPLE_MANAGE_SUBSCRIPTIONS_URL;
  }
  const baseProductId = typeof productId === 'string' ? productId.trim().split(':')[0] : '';
  if (baseProductId) {
    return `${GOOGLE_PLAY_MANAGE_SUBSCRIPTIONS_URL}&sku=${encodeURIComponent(baseProductId)}`;
  }
  return GOOGLE_PLAY_MANAGE_SUBSCRIPTIONS_URL;
}

export async function openManageSubscriptions(productId?: string | null): Promise<boolean> {
  const url = getManageSubscriptionsUrl(productId);
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    if (Platform.OS !== 'ios' && url !== GOOGLE_PLAY_MANAGE_SUBSCRIPTIONS_URL) {
      try {
        await Linking.openURL(GOOGLE_PLAY_MANAGE_SUBSCRIPTIONS_URL);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}
