import { Appearance } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import fs from 'node:fs';
import path from 'node:path';
import {
  COMPONENT_SIZE,
  DARK_COLORS,
  LIGHT_COLORS,
  RADIUS,
  SPACING,
  getHitSlop,
  getSurfaceElevation,
  useThemeStore,
} from '@/utils/theme';
import { checkColorContrast } from '@/utils/accessibility';
import { SUBTLE_BADGE_TEXT } from '@/components/ui/Badge';

function compositeOverHex(overlay: string, baseHex: string): string {
  const match = overlay.match(/^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/);
  if (!match) return overlay;
  const [, rStr, gStr, bStr, aStr] = match;
  const a = Number(aStr);
  const bg = baseHex.replace('#', '');
  const bgR = parseInt(bg.substring(0, 2), 16);
  const bgG = parseInt(bg.substring(2, 4), 16);
  const bgB = parseInt(bg.substring(4, 6), 16);
  const toHex = (fg: number, b: number) =>
    Math.round(fg * a + b * (1 - a))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(Number(rStr), bgR)}${toHex(Number(gStr), bgG)}${toHex(Number(bStr), bgB)}`;
}

const AA_TEXT_PAIRS: readonly (readonly [keyof typeof DARK_COLORS, keyof typeof DARK_COLORS])[] = [
  ['text', 'background'],
  ['text', 'card'],
  ['textSecondary', 'background'],
  ['textSecondary', 'card'],
  ['textMuted', 'background'],
  ['textMuted', 'card'],
  ['primaryText', 'primary'],
  ['primaryAccent', 'background'],
  ['primaryAccent', 'card'],
  ['secondaryText', 'secondary'],
  ['success', 'background'],
  ['success', 'card'],
  ['onSuccess', 'success'],
  ['error', 'background'],
  ['error', 'card'],
  ['onError', 'error'],
  ['warning', 'background'],
  ['warning', 'card'],
  ['onWarning', 'warning'],
  ['info', 'background'],
  ['info', 'card'],
  ['onInfo', 'info'],
  ['tabActive', 'tabBackground'],
  ['tabActive', 'card'],
  ['tabInactive', 'tabBackground'],
  ['tabInactive', 'card'],
];

const AA_UI_PAIRS: readonly (readonly [keyof typeof DARK_COLORS, keyof typeof DARK_COLORS])[] = [
  ['primary', 'background'],
  ['primary', 'card'],
  ['borderStrong', 'background'],
  ['borderStrong', 'card'],
];

describe('Design System Tokens (WCAG 2.2 AA & W3C DTCG)', () => {
  afterEach(() => {
    useThemeStore.setState({ themeMode: 'dark', isDark: true });
  });

  it('passes WCAG 2.2 AA (>= 4.5:1) for all semantic text pairs in DARK and LIGHT themes', () => {
    for (const [fg, bg] of AA_TEXT_PAIRS) {
      const dark = checkColorContrast(DARK_COLORS[fg], DARK_COLORS[bg]);
      const light = checkColorContrast(LIGHT_COLORS[fg], LIGHT_COLORS[bg]);
      expect({ pair: `DARK ${fg}/${bg}`, ...dark }).toMatchObject({ passes: true });
      expect({ pair: `LIGHT ${fg}/${bg}`, ...light }).toMatchObject({ passes: true });
    }
  });

  it('passes WCAG 2.2 SC 1.4.11 (>= 3.0:1) for non-text UI boundaries', () => {
    for (const [fg, bg] of AA_UI_PAIRS) {
      const dark = checkColorContrast(DARK_COLORS[fg], DARK_COLORS[bg], true);
      const light = checkColorContrast(LIGHT_COLORS[fg], LIGHT_COLORS[bg], true);
      expect({ pair: `DARK ${fg}/${bg}`, ...dark }).toMatchObject({ passes: true });
      expect({ pair: `LIGHT ${fg}/${bg}`, ...light }).toMatchObject({ passes: true });
    }
  });

  it('validates W3C DTCG design-tokens.json structure and alignment with runtime tokens', () => {
    const manifestPath = path.resolve(__dirname, '../../tokens/design-tokens.json');
    const raw = fs.readFileSync(manifestPath, 'utf8');
    const tokens = JSON.parse(raw);

    expect(tokens.$extensions['com.delipucash.meta'].specification).toBe('W3C DTCG v2025.10');
    expect(tokens.spacing.base.$type).toBe('dimension');
    expect(tokens.spacing.base.$value.value).toBe(SPACING.base);
    expect(tokens.radius.base.$value.value).toBe(RADIUS.base);
    expect(tokens.component.size.touchTarget.$value.value).toBe(COMPONENT_SIZE.touchTarget);

    const resolveRef = (value: string): string => {
      if (!value.startsWith('{') || !value.endsWith('}')) return value;
      const keys = value.slice(1, -1).split('.');
      let current: Record<string, unknown> = tokens;
      for (const k of keys) {
        current = current[k] as Record<string, unknown>;
      }
      return String(current.$value);
    };

    for (const [key, token] of Object.entries(tokens.semantic.color.dark)) {
      const resolved = resolveRef((token as { $value: string }).$value);
      expect(resolved).toBe(DARK_COLORS[key as keyof typeof DARK_COLORS]);
    }

    for (const [key, token] of Object.entries(tokens.semantic.color.light)) {
      const resolved = resolveRef((token as { $value: string }).$value);
      expect(resolved).toBe(LIGHT_COLORS[key as keyof typeof LIGHT_COLORS]);
    }

    expect(tokens.elevation.light.md.$type).toBe('shadow');
    expect(tokens.elevation.light.md.$value.blur.value).toBe(4);
  });

  it('supports system | light | dark modes while keeping toggleTheme backward-compatible', () => {
    useThemeStore.getState().setThemeMode('light');
    expect(useThemeStore.getState().themeMode).toBe('light');
    expect(useThemeStore.getState().isDark).toBe(false);

    useThemeStore.getState().toggleTheme();
    expect(useThemeStore.getState().themeMode).toBe('dark');
    expect(useThemeStore.getState().isDark).toBe(true);

    useThemeStore.getState().setThemeMode('system');
    expect(useThemeStore.getState().themeMode).toBe('system');
    expect(typeof useThemeStore.getState().isDark).toBe('boolean');
  });

  it('notifies subscribers when rehydrating themeMode="system" against a different OS scheme', async () => {
    const schemeSpy = jest.spyOn(Appearance, 'getColorScheme').mockReturnValue('light');
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(
      JSON.stringify({ state: { themeMode: 'system', isDark: true }, version: 0 }),
    );

    const listener = jest.fn();
    const unsub = useThemeStore.subscribe(listener);
    await useThemeStore.persist.rehydrate();
    unsub();
    schemeSpy.mockRestore();

    expect(useThemeStore.getState().themeMode).toBe('system');
    expect(useThemeStore.getState().isDark).toBe(false);
    expect(listener).toHaveBeenCalled();
  });

  it('migrates legacy persisted theme state missing themeMode', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(
      JSON.stringify({ state: { isDark: false }, version: 0 }),
    );

    await useThemeStore.persist.rehydrate();

    expect(useThemeStore.getState().themeMode).toBe('light');
    expect(useThemeStore.getState().isDark).toBe(false);
  });

  it('passes WCAG 2.2 AA (>= 4.5:1) for subtle Badge text composited over translucent tints', () => {
    const tones = ['primary', 'success', 'warning', 'error', 'info'] as const;
    const bases = ['background', 'card', 'surfaceSubtle'] as const;
    const subtleBgKeys = {
      primary: 'primarySubtle',
      success: 'successSubtle',
      warning: 'warningSubtle',
      error: 'errorSubtle',
      info: 'infoSubtle',
    } as const;

    for (const mode of ['light', 'dark'] as const) {
      const colors = mode === 'dark' ? DARK_COLORS : LIGHT_COLORS;
      const textMap = SUBTLE_BADGE_TEXT[mode];
      for (const tone of tones) {
        for (const base of bases) {
          const compositedBg = compositeOverHex(colors[subtleBgKeys[tone]], colors[base]);
          const result = checkColorContrast(textMap[tone], compositedBg);
          expect({ mode, tone, base, compositedBg, ...result }).toMatchObject({ passes: true });
        }
      }
    }
  });

  it('computes hitSlop to guarantee >= 48dp interactive target area', () => {
    const small = getHitSlop(32, 32);
    expect(32 + (small.left ?? 0) + (small.right ?? 0)).toBeGreaterThanOrEqual(48);
    expect(32 + (small.top ?? 0) + (small.bottom ?? 0)).toBeGreaterThanOrEqual(48);

    const exact = getHitSlop(48, 48);
    expect(exact).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });
  });

  it('uses tonal surface progression in dark mode without black drop shadows', () => {
    const l0 = getSurfaceElevation(0, true, DARK_COLORS);
    const l1 = getSurfaceElevation(1, true, DARK_COLORS);
    const l2 = getSurfaceElevation(2, true, DARK_COLORS);
    const l3 = getSurfaceElevation(3, true, DARK_COLORS);

    expect(l0.backgroundColor).toBe(DARK_COLORS.background);
    expect(l1.backgroundColor).toBe(DARK_COLORS.elevated);
    expect(l2.backgroundColor).toBe(DARK_COLORS.card);
    expect(l3.backgroundColor).toBe(DARK_COLORS.surfaceSubtle);
  });
});
