import { useTheme } from '@/utils/theme';

type LegacyColorName =
  | 'text'
  | 'background'
  | 'tint'
  | 'icon'
  | 'tabIconDefault'
  | 'tabIconSelected';

export function useThemeColor(
  props: { light?: string; dark?: string },
  colorName: LegacyColorName,
): string {
  const { colors, isDark } = useTheme();
  const override = props[isDark ? 'dark' : 'light'];

  if (override) {
    return override;
  }

  switch (colorName) {
    case 'text':
      return colors.text;
    case 'background':
      return colors.background;
    case 'tint':
      return colors.primaryAccent;
    case 'icon':
      return colors.textMuted;
    case 'tabIconDefault':
      return colors.tabInactive;
    case 'tabIconSelected':
      return colors.tabActive;
  }
}
