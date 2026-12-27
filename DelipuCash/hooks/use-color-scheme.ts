import { useThemeStore } from '@/utils/theme';

export function useColorScheme(): 'light' | 'dark' {
  return useThemeStore((state) => (state.isDark ? 'dark' : 'light'));
}
