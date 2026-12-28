import { Linking } from 'react-native';

export const AD_CTA_LABELS: Record<string, string> = {
  learn_more: 'Learn More',
  shop_now: 'Shop Now',
  sign_up: 'Sign Up',
  download: 'Download',
  contact_us: 'Contact Us',
  get_offer: 'Get Offer',
  book_now: 'Book Now',
  watch_more: 'Watch More',
  watch_video: 'Watch Video',
  apply_now: 'Apply Now',
  subscribe: 'Subscribe',
  get_quote: 'Get Quote',
};

export function getAdCtaLabel(cta?: string | null): string {
  if (!cta) return 'Learn More';
  return AD_CTA_LABELS[cta] ?? 'Learn More';
}

export function isSafeAdUrl(url?: string | null): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return parsed.hostname === 'localhost' || parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

export async function openSafeAdUrl(url?: string | null): Promise<boolean> {
  if (!isSafeAdUrl(url)) return false;
  const trimmed = (url as string).trim();
  try {
    const supported = await Linking.canOpenURL(trimmed);
    if (!supported) return false;
    await Linking.openURL(trimmed);
    return true;
  } catch {
    return false;
  }
}
