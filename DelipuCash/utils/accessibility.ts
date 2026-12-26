import { useSyncExternalStore } from 'react';
import {
  AccessibilityInfo,
  PixelRatio,
  Platform,
} from 'react-native';

export const MIN_TOUCH_TARGET = 44;
export const RECOMMENDED_TOUCH_TARGET = 48;
export const MIN_CONTRAST_RATIO_NORMAL = 4.5;
export const MIN_CONTRAST_RATIO_LARGE = 3;
export const LARGE_TEXT_SIZE = 18;
export const LARGE_TEXT_BOLD_SIZE = 14;

type AccessibilityKey =
  | 'isScreenReaderEnabled'
  | 'isReduceMotionEnabled'
  | 'isBoldTextEnabled'
  | 'isGrayscaleEnabled'
  | 'isInvertColorsEnabled';

type AccessibilityState = Record<AccessibilityKey, boolean>;

const DEFAULT_STATE: AccessibilityState = {
  isScreenReaderEnabled: false,
  isReduceMotionEnabled: false,
  isBoldTextEnabled: false,
  isGrayscaleEnabled: false,
  isInvertColorsEnabled: false,
};

let storeState: AccessibilityState = { ...DEFAULT_STATE };
const subscribers: Record<AccessibilityKey, Set<() => void>> = {
  isScreenReaderEnabled: new Set(),
  isReduceMotionEnabled: new Set(),
  isBoldTextEnabled: new Set(),
  isGrayscaleEnabled: new Set(),
  isInvertColorsEnabled: new Set(),
};
const activeSubscriptions: Partial<Record<AccessibilityKey, { remove: () => void }>> = {};
const initializedKeys = new Set<AccessibilityKey>();
const eventReceivedKeys = new Set<AccessibilityKey>();

const KEY_CONFIG: Record<
  AccessibilityKey,
  {
    iosOnly?: boolean;
    event:
      | 'screenReaderChanged'
      | 'reduceMotionChanged'
      | 'boldTextChanged'
      | 'grayscaleChanged'
      | 'invertColorsChanged';
    query: () => Promise<boolean>;
  }
> = {
  isScreenReaderEnabled: {
    event: 'screenReaderChanged',
    query: () => AccessibilityInfo.isScreenReaderEnabled(),
  },
  isReduceMotionEnabled: {
    event: 'reduceMotionChanged',
    query: () => AccessibilityInfo.isReduceMotionEnabled(),
  },
  isBoldTextEnabled: {
    iosOnly: true,
    event: 'boldTextChanged',
    query: () => AccessibilityInfo.isBoldTextEnabled(),
  },
  isGrayscaleEnabled: {
    iosOnly: true,
    event: 'grayscaleChanged',
    query: () => AccessibilityInfo.isGrayscaleEnabled(),
  },
  isInvertColorsEnabled: {
    iosOnly: true,
    event: 'invertColorsChanged',
    query: () => AccessibilityInfo.isInvertColorsEnabled(),
  },
};

function notify(key: AccessibilityKey, nextValue: boolean): void {
  if (storeState[key] === nextValue) return;
  storeState = { ...storeState, [key]: nextValue };
  subscribers[key].forEach((listener) => listener());
}

function ensureInitialized(key: AccessibilityKey): void {
  if (initializedKeys.has(key)) return;
  const cfg = KEY_CONFIG[key];
  if (cfg.iosOnly && Platform.OS !== 'ios') return;

  initializedKeys.add(key);

  if (typeof cfg.query === 'function') {
    try {
      Promise.resolve(cfg.query())
        .then((enabled) => {
          if (initializedKeys.has(key) && !eventReceivedKeys.has(key)) {
            notify(key, Boolean(enabled));
          }
        })
        .catch(() => {});
    } catch {
      // Ignore synchronous native bridge errors so listener registration still proceeds.
    }
  }

  if (typeof AccessibilityInfo?.addEventListener === 'function') {
    activeSubscriptions[key] = AccessibilityInfo.addEventListener(cfg.event, (enabled) => {
      eventReceivedKeys.add(key);
      notify(key, Boolean(enabled));
    });
  }
}

function createAccessibilityHook(key: AccessibilityKey): () => boolean {
  const subscribe = (listener: () => void) => {
    ensureInitialized(key);
    subscribers[key].add(listener);
    return () => {
      subscribers[key].delete(listener);
    };
  };
  const getSnapshot = () => storeState[key];
  const getServerSnapshot = () => false;

  return function useAccessibilityFlag(): boolean {
    return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  };
}

export const useScreenReader = createAccessibilityHook('isScreenReaderEnabled');
export const useReducedMotion = createAccessibilityHook('isReduceMotionEnabled');
export const useBoldText = createAccessibilityHook('isBoldTextEnabled');
export const useGrayscale = createAccessibilityHook('isGrayscaleEnabled');
export const useInvertColors = createAccessibilityHook('isInvertColorsEnabled');

export function __resetAccessibilityStoreForTests(): void {
  (Object.keys(activeSubscriptions) as AccessibilityKey[]).forEach((key) => {
    activeSubscriptions[key]?.remove?.();
    delete activeSubscriptions[key];
  });
  initializedKeys.clear();
  eventReceivedKeys.clear();
  (Object.keys(subscribers) as AccessibilityKey[]).forEach((key) => {
    subscribers[key].clear();
  });
  storeState = { ...DEFAULT_STATE };
}

export function useAccessibilitySettings() {
  const isScreenReaderEnabled = useScreenReader();
  const isReduceMotionEnabled = useReducedMotion();
  const isBoldTextEnabled = useBoldText();
  const isGrayscaleEnabled = useGrayscale();
  const isInvertColorsEnabled = useInvertColors();

  return {
    isScreenReaderEnabled,
    isReduceMotionEnabled,
    isBoldTextEnabled,
    isGrayscaleEnabled,
    isInvertColorsEnabled,
  };
}

export function announce(message: string): void {
  AccessibilityInfo.announceForAccessibility(message);
}

export function announcePolite(message: string): void {
  if (Platform.OS === 'android') {
    setTimeout(() => {
      AccessibilityInfo.announceForAccessibility(message);
    }, 500);
  } else {
    AccessibilityInfo.announceForAccessibility(message);
  }
}

export function getAccessibleFontSize(
  baseFontSize: number,
  maxMultiplier: number = 1.75,
): number {
  const fontScale = PixelRatio.getFontScale();
  const scaledSize = baseFontSize * Math.min(fontScale, maxMultiplier);
  return Math.round(scaledSize);
}

export function ensureMinTouchTarget(
  size: number,
  minimum: number = MIN_TOUCH_TARGET,
): number {
  return Math.max(size, minimum);
}

export function getRelativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((c) => {
    const sRGB = c / 255;
    return sRGB <= 0.03928
      ? sRGB / 12.92
      : Math.pow((sRGB + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function getContrastRatio(
  color1: [number, number, number],
  color2: [number, number, number],
): number {
  const lum1 = getRelativeLuminance(color1);
  const lum2 = getRelativeLuminance(color2);
  const lighter = Math.max(lum1, lum2);
  const darker = Math.min(lum1, lum2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function meetsContrastRequirement(
  ratio: number,
  isLargeText: boolean = false,
): boolean {
  const minRatio = isLargeText ? MIN_CONTRAST_RATIO_LARGE : MIN_CONTRAST_RATIO_NORMAL;
  return ratio >= minRatio;
}

export function hexToRgb(hex: string): [number, number, number] | null {
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[a-f\d]{3}$/i.test(cleaned)) {
    return [
      parseInt(cleaned[0] + cleaned[0], 16),
      parseInt(cleaned[1] + cleaned[1], 16),
      parseInt(cleaned[2] + cleaned[2], 16),
    ];
  }
  const result = /^([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(cleaned);
  return result
    ? [
        parseInt(result[1], 16),
        parseInt(result[2], 16),
        parseInt(result[3], 16),
      ]
    : null;
}

export function checkColorContrast(
  foreground: string,
  background: string,
  isLargeText: boolean = false,
): { ratio: number; passes: boolean } {
  const fgRgb = hexToRgb(foreground);
  const bgRgb = hexToRgb(background);

  if (!fgRgb || !bgRgb) {
    return { ratio: 0, passes: false };
  }

  const ratio = getContrastRatio(fgRgb, bgRgb);
  const passes = meetsContrastRequirement(ratio, isLargeText);

  return { ratio: Math.round(ratio * 100) / 100, passes };
}

export function getMaxFontSizeMultiplier(
  elementType: 'body' | 'heading' | 'caption' | 'button' | 'label',
): number {
  switch (elementType) {
    case 'heading':
      return 1.5;
    case 'body':
      return 1.75;
    case 'caption':
      return 1.5;
    case 'button':
      return 1.35;
    case 'label':
      return 1.4;
    default:
      return 1.75;
  }
}

export function formatMoneyForAccessibility(
  amount: number,
  currency: string = 'UGX',
): string {
  const formatter = new Intl.NumberFormat('en-UG', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
  });
  return formatter.format(amount).replace('UGX', 'Ugandan shillings ');
}

export function formatCountForAccessibility(
  count: number,
  singular: string,
  plural: string,
): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function formatDurationForAccessibility(seconds: number): string {
  if (seconds < 60) {
    return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  }
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  let result = `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  if (remainingSeconds > 0) {
    result += ` and ${remainingSeconds} ${remainingSeconds === 1 ? 'second' : 'seconds'}`;
  }
  return result;
}

export function formatPercentageForAccessibility(value: number, total: number): string {
  if (!Number.isFinite(total) || total <= 0) {
    return '0 percent complete';
  }
  const percentage = Math.round((value / total) * 100);
  return `${percentage} percent complete, ${value} out of ${total}`;
}

export function getCardAccessibilityProps(options: {
  title: string;
  description?: string;
  action?: string;
  isDisabled?: boolean;
}): {
  accessible: boolean;
  accessibilityRole: 'button';
  accessibilityLabel: string;
  accessibilityHint: string;
  accessibilityState: { disabled: boolean };
} {
  const { title, description, action, isDisabled = false } = options;

  let label = title;
  if (description) {
    label += `. ${description}`;
  }

  const hint = action || 'Double tap to open';

  return {
    accessible: true,
    accessibilityRole: 'button',
    accessibilityLabel: label,
    accessibilityHint: hint,
    accessibilityState: { disabled: isDisabled },
  };
}

export function getProgressAccessibilityProps(options: {
  label: string;
  value: number;
  max: number;
}): {
  accessible: boolean;
  accessibilityRole: 'progressbar';
  accessibilityLabel: string;
  accessibilityValue: {
    min: number;
    max: number;
    now: number;
    text: string;
  };
} {
  const { label, value, max } = options;
  const percentage = max > 0 ? Math.round((value / max) * 100) : 0;

  return {
    accessible: true,
    accessibilityRole: 'progressbar',
    accessibilityLabel: label,
    accessibilityValue: {
      min: 0,
      max,
      now: value,
      text: `${percentage}%`,
    },
  };
}

export function getSectionHeaderAccessibilityProps(options: {
  title: string;
  level?: 1 | 2 | 3 | 4 | 5 | 6;
}): {
  accessible: boolean;
  accessibilityRole: 'header';
  accessibilityLabel: string;
} {
  return {
    accessible: true,
    accessibilityRole: 'header',
    accessibilityLabel: options.title,
  };
}

export default {
  MIN_TOUCH_TARGET,
  RECOMMENDED_TOUCH_TARGET,
  MIN_CONTRAST_RATIO_NORMAL,
  MIN_CONTRAST_RATIO_LARGE,
  LARGE_TEXT_SIZE,
  LARGE_TEXT_BOLD_SIZE,
  useScreenReader,
  useReducedMotion,
  useBoldText,
  useGrayscale,
  useInvertColors,
  useAccessibilitySettings,
  __resetAccessibilityStoreForTests,
  announce,
  announcePolite,
  getAccessibleFontSize,
  ensureMinTouchTarget,
  getContrastRatio,
  meetsContrastRequirement,
  hexToRgb,
  checkColorContrast,
  getMaxFontSizeMultiplier,
  formatMoneyForAccessibility,
  formatCountForAccessibility,
  formatDurationForAccessibility,
  formatPercentageForAccessibility,
  getCardAccessibilityProps,
  getProgressAccessibilityProps,
  getSectionHeaderAccessibilityProps,
};
