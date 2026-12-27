import { useEffect, useState } from 'react';
import { useThemeStore } from '@/utils/theme';

export function useColorScheme(): 'light' | 'dark' {
  const [hasHydrated, setHasHydrated] = useState(false);
  const scheme = useThemeStore((state) => (state.isDark ? 'dark' : 'light'));

  useEffect(() => {
    setHasHydrated(true);
  }, []);

  if (hasHydrated) {
    return scheme;
  }

  return 'dark';
}
