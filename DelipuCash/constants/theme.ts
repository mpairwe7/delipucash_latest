import { Platform } from 'react-native';
import { DARK_COLORS, LIGHT_COLORS } from '@/utils/theme';

export const Colors = {
  light: {
    text: LIGHT_COLORS.text,
    background: LIGHT_COLORS.background,
    tint: LIGHT_COLORS.primaryAccent,
    icon: LIGHT_COLORS.textMuted,
    tabIconDefault: LIGHT_COLORS.tabInactive,
    tabIconSelected: LIGHT_COLORS.tabActive,
  },
  dark: {
    text: DARK_COLORS.text,
    background: DARK_COLORS.background,
    tint: DARK_COLORS.primaryAccent,
    icon: DARK_COLORS.textMuted,
    tabIconDefault: DARK_COLORS.tabInactive,
    tabIconSelected: DARK_COLORS.tabActive,
  },
};

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    serif: "Georgia, 'Times New Roman', serif",
    rounded: "'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Meiryo, 'MS PGothic', sans-serif",
    mono: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  },
});
