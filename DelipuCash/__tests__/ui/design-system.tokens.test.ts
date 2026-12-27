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
import { checkColorContrast, hexToRgb } from '@/utils/accessibility';
import { SUBTLE_BADGE_TEXT } from '@/components/ui/Badge';
import { CHART_ACCENTS_DARK, CHART_ACCENTS_LIGHT } from '@/components/ui/SurveyCharts';

function compositeOverHex(overlay: string, baseHex: string): string {
  const match = overlay.match(/^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/);
  if (!match) return overlay;
  const baseRgb = hexToRgb(baseHex);
  if (!baseRgb) return overlay;
  const [, rStr, gStr, bStr, aStr] = match;
  const a = Number(aStr);
  const [bgR, bgG, bgB] = baseRgb;
  const toHex = (fg: number, b: number) =>
    Math.round(fg * a + b * (1 - a))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(Number(rStr), bgR)}${toHex(Number(gStr), bgG)}${toHex(Number(bStr), bgB)}`;
}

const AA_TEXT_PAIRS: readonly (readonly [keyof typeof DARK_COLORS, keyof typeof DARK_COLORS])[] = [
  ['text', 'background'],
  ['text', 'card'],
  ['text', 'surfaceSubtle'],
  ['text', 'surfaceHighest'],
  ['textSecondary', 'background'],
  ['textSecondary', 'card'],
  ['textSecondary', 'surfaceSubtle'],
  ['textSecondary', 'surfaceHighest'],
  ['textMuted', 'background'],
  ['textMuted', 'card'],
  ['textMuted', 'surfaceSubtle'],
  ['textMuted', 'surfaceHighest'],
  ['primaryText', 'primary'],
  ['primaryAccent', 'background'],
  ['primaryAccent', 'card'],
  ['primaryAccent', 'surfaceSubtle'],
  ['primaryAccent', 'surfaceHighest'],
  ['secondaryText', 'secondary'],
  ['success', 'background'],
  ['success', 'card'],
  ['success', 'surfaceSubtle'],
  ['success', 'surfaceHighest'],
  ['onSuccess', 'success'],
  ['error', 'background'],
  ['error', 'card'],
  ['error', 'surfaceSubtle'],
  ['error', 'surfaceHighest'],
  ['onError', 'error'],
  ['warning', 'background'],
  ['warning', 'card'],
  ['warning', 'surfaceSubtle'],
  ['warning', 'surfaceHighest'],
  ['onWarning', 'warning'],
  ['info', 'background'],
  ['info', 'card'],
  ['info', 'surfaceSubtle'],
  ['info', 'surfaceHighest'],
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

  it('validates strict W3C DTCG v2025.10 design-tokens.json structure and runtime parity', () => {
    const manifestPath = path.resolve(__dirname, '../../tokens/design-tokens.json');
    const raw = fs.readFileSync(manifestPath, 'utf8');
    const tokens = JSON.parse(raw);

    expect(tokens.$schema).toBe('https://www.designtokens.org/schemas/2025.10/format.json');
    expect(tokens.$extensions['com.delipucash.meta'].specification).toBe('W3C DTCG v2025.10');
    expect(tokens.spacing.base.$type).toBe('dimension');
    expect(tokens.spacing.base.$value.value).toBe(SPACING.base);
    expect(tokens.radius.base.$value.value).toBe(RADIUS.base);
    expect(tokens.component.size.touchTarget.$value.value).toBe(COMPONENT_SIZE.touchTarget);

    type DtcgColor = {
      colorSpace: string;
      components: number[];
      alpha?: number;
      hex: string;
    };

    const assertDtcgColorObject = (value: unknown, label: string): DtcgColor => {
      expect({ label, type: typeof value }).toEqual({ label, type: 'object' });
      const c = value as DtcgColor;
      expect({ label, colorSpace: c.colorSpace }).toEqual({ label, colorSpace: 'srgb' });
      expect(Array.isArray(c.components) && c.components.length === 3).toBe(true);
      expect(c.hex).toMatch(/^#[0-9A-F]{6}$/);
      const expectedRgb = [
        parseInt(c.hex.slice(1, 3), 16) / 255,
        parseInt(c.hex.slice(3, 5), 16) / 255,
        parseInt(c.hex.slice(5, 7), 16) / 255,
      ];
      for (let i = 0; i < 3; i++) {
        const ch = c.components[i];
        expect(Number.isFinite(ch) && ch >= 0 && ch <= 1).toBe(true);
        expect({ label, channel: i, diff: Math.abs(ch - expectedRgb[i]) <= 0.0002 }).toEqual({
          label,
          channel: i,
          diff: true,
        });
      }
      if (c.alpha !== undefined) {
        expect(typeof c.alpha === 'number' && c.alpha >= 0 && c.alpha < 1).toBe(true);
      }
      return c;
    };

    const assertDtcgDimension = (value: unknown, label: string): void => {
      expect({ label, type: typeof value }).toEqual({ label, type: 'object' });
      const d = value as { value?: unknown; unit?: unknown };
      expect({ label, validValue: typeof d.value === 'number' && Number.isFinite(d.value) }).toEqual({
        label,
        validValue: true,
      });
      expect({ label, validUnit: d.unit === 'px' || d.unit === 'rem' }).toEqual({
        label,
        validUnit: true,
      });
    };

    const assertDtcgDuration = (value: unknown, label: string): void => {
      expect({ label, type: typeof value }).toEqual({ label, type: 'object' });
      const d = value as { value?: unknown; unit?: unknown };
      expect({ label, validValue: typeof d.value === 'number' && d.value >= 0 }).toEqual({
        label,
        validValue: true,
      });
      expect({ label, validUnit: d.unit === 'ms' || d.unit === 's' }).toEqual({
        label,
        validUnit: true,
      });
    };

    const resolveTokenNode = (ref: string, trail: string, seen: Set<string>): Record<string, unknown> => {
      if (seen.has(ref)) {
        throw new Error(`Circular token alias detected at ${trail}: ${ref}`);
      }
      seen.add(ref);
      const keys = ref.slice(1, -1).split('.');
      let current: unknown = tokens;
      for (const k of keys) {
        if (!current || typeof current !== 'object' || !(k in (current as Record<string, unknown>))) {
          throw new Error(`Unresolved token alias at ${trail}: ${ref}`);
        }
        current = (current as Record<string, unknown>)[k];
      }
      const node = current as Record<string, unknown>;
      if (typeof node.$value === 'string' && /^\{.+\}$/.test(node.$value)) {
        return resolveTokenNode(node.$value, trail, seen);
      }
      return node;
    };

    const dtcgToRuntime = (c: DtcgColor): string => {
      if (c.alpha === undefined) return c.hex;
      const r = parseInt(c.hex.slice(1, 3), 16);
      const g = parseInt(c.hex.slice(3, 5), 16);
      const b = parseInt(c.hex.slice(5, 7), 16);
      return `rgba(${r}, ${g}, ${b}, ${Number(c.alpha)})`;
    };

    const validateTree = (node: unknown, trail: string): void => {
      if (!node || typeof node !== 'object' || Array.isArray(node)) return;
      const record = node as Record<string, unknown>;
      if (typeof record.$type === 'string') {
        const val = record.$value;
        if (typeof val === 'string' && /^\{.+\}$/.test(val)) {
          resolveTokenNode(val, trail, new Set());
          return;
        }
        switch (record.$type) {
          case 'color':
            assertDtcgColorObject(val, trail);
            return;
          case 'dimension':
            assertDtcgDimension(val, trail);
            return;
          case 'duration':
            assertDtcgDuration(val, trail);
            return;
          case 'cubicBezier':
            expect(Array.isArray(val) && val.length === 4 && val.every((n) => typeof n === 'number' && Number.isFinite(n))).toBe(true);
            return;
          case 'fontFamily':
            expect(typeof val === 'string' || (Array.isArray(val) && val.every((v) => typeof v === 'string'))).toBe(true);
            return;
          case 'number':
            expect(typeof val === 'number' && Number.isFinite(val)).toBe(true);
            return;
          case 'shadow': {
            const shadow = val as Record<string, unknown>;
            assertDtcgColorObject(shadow.color, `${trail}.color`);
            assertDtcgDimension(shadow.offsetX, `${trail}.offsetX`);
            assertDtcgDimension(shadow.offsetY, `${trail}.offsetY`);
            assertDtcgDimension(shadow.blur, `${trail}.blur`);
            assertDtcgDimension(shadow.spread, `${trail}.spread`);
            return;
          }
          default:
            return;
        }
      }
      for (const [k, v] of Object.entries(record)) {
        if (k.startsWith('$')) continue;
        validateTree(v, trail ? `${trail}.${k}` : k);
      }
    };

    validateTree(tokens, '');

    const resolveColor = (value: unknown, trail = 'resolved'): string => {
      if (typeof value === 'string' && value.startsWith('{') && value.endsWith('}')) {
        const target = resolveTokenNode(value, trail, new Set());
        return resolveColor(target.$value, trail);
      }
      return dtcgToRuntime(assertDtcgColorObject(value, trail));
    };

    const normalizeRuntimeColor = (val: string): string => {
      const m = val.match(/^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/);
      if (!m) return val.toUpperCase();
      return `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${Number(m[4])})`;
    };

    expect(Object.keys(tokens.semantic.color.dark).sort()).toEqual(Object.keys(DARK_COLORS).sort());
    expect(Object.keys(tokens.semantic.color.light).sort()).toEqual(Object.keys(LIGHT_COLORS).sort());

    for (const [key, token] of Object.entries(tokens.semantic.color.dark)) {
      const resolved = resolveColor((token as { $value: unknown }).$value, `dark.${key}`);
      expect(resolved).toBe(normalizeRuntimeColor(DARK_COLORS[key as keyof typeof DARK_COLORS]));
    }

    for (const [key, token] of Object.entries(tokens.semantic.color.light)) {
      const resolved = resolveColor((token as { $value: unknown }).$value, `light.${key}`);
      expect(resolved).toBe(normalizeRuntimeColor(LIGHT_COLORS[key as keyof typeof LIGHT_COLORS]));
    }

    expect(Object.keys(tokens.component.badge.subtleText).sort()).toEqual(Object.keys(SUBTLE_BADGE_TEXT).sort());
    for (const mode of ['dark', 'light'] as const) {
      expect(Object.keys(tokens.component.badge.subtleText[mode]).sort()).toEqual(
        Object.keys(SUBTLE_BADGE_TEXT[mode]).sort(),
      );
      for (const [tone, hex] of Object.entries(SUBTLE_BADGE_TEXT[mode])) {
        const token = tokens.component.badge.subtleText[mode][tone];
        expect(resolveColor(token.$value, `badge.subtleText.${mode}.${tone}`)).toBe(hex.toUpperCase());
      }
    }

    expect(tokens.elevation.light.md.$type).toBe('shadow');
    expect(tokens.elevation.light.md.$value.blur.value).toBe(4);
  });

  it('enforces repo-wide static design system invariants across app/ and components/', () => {
    const roots = [
      path.resolve(__dirname, '../../app'),
      path.resolve(__dirname, '../../components'),
    ];
    const sourceFiles: string[] = [];
    const walk = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name)) sourceFiles.push(full);
      }
    };
    roots.forEach(walk);

    const stripComments = (src: string): string =>
      src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    const sources = sourceFiles.map((file) => ({
      rel: path.relative(path.resolve(__dirname, '../..'), file),
      content: stripComments(fs.readFileSync(file, 'utf8')),
    }));

    const invariants: readonly [string, RegExp][] = [
      ['reanimated useReducedMotion import', /import\s*\{[^}]*\buseReducedMotion\b[^}]*\}\s*from\s*['"]react-native-reanimated['"]/],
      ['deprecated utils/responsive import', /(?:from\s+|(?:require|import)\s*\(\s*)['"`](?:@\/|\.{1,2}\/)*utils\/responsive(?:\/index)?(?:\.[jt]sx?)?['"`]/],
      ['deprecated constants/theme import', /(?:from\s+|(?:require|import)\s*\(\s*)['"`](?:@\/|\.{1,2}\/)*constants\/theme(?:\/index)?(?:\.[jt]sx?)?['"`]/],
      ['static Dimensions.get()', /Dimensions\.get\s*\(/],
      ['useNativeDriver: false', /useNativeDriver\s*:\s*false/],
      ['allowFontScaling={false}', /allowFontScaling\s*=\s*\{\s*false\s*\}/],
      ['legacy Animated.loop()', /Animated\.loop\s*\(/],
      ['raw AccessibilityInfo motion/screen-reader listener', /AccessibilityInfo\??\.(?:isReduceMotionEnabled|isScreenReaderEnabled)\s*\(|AccessibilityInfo\[['"`](?:isReduceMotionEnabled|isScreenReaderEnabled)['"`]\]|\{\s*(?:isReduceMotionEnabled|isScreenReaderEnabled)\b[^}]*\}\s*=\s*AccessibilityInfo|addEventListener\s*\(\s*['"`](?:reduceMotionChanged|screenReaderChanged)['"`]/],
      ['hardcoded Modal animationType', /animationType\s*=\s*(?:\{\s*)?['"`](?:slide|fade)['"`]/],
    ];

    for (const [label, pattern] of invariants) {
      const violations = sources
        .filter((s) => pattern.test(s.content))
        .map((s) => s.rel);
      expect({ label, violations }).toEqual({ label, violations: [] });
    }

    const unguardedWithRepeat = sources
      .filter((s) => {
        if (!/withRepeat\s*\(/.test(s.content)) return false;
        return !/\bcancelAnimation\b/.test(s.content) || !/\buseReducedMotion\b/.test(s.content);
      })
      .map((s) => s.rel);
    expect({ label: 'withRepeat without cancelAnimation + useReducedMotion', violations: unguardedWithRepeat }).toEqual({
      label: 'withRepeat without cancelAnimation + useReducedMotion',
      violations: [],
    });

    for (const hex of CHART_ACCENTS_DARK) {
      expect({ theme: 'dark', hex, bg: 'card', ...checkColorContrast(hex, DARK_COLORS.card) }).toMatchObject({ passes: true });
      expect({ theme: 'dark', hex, bg: 'background', ...checkColorContrast(hex, DARK_COLORS.background) }).toMatchObject({ passes: true });
    }
    for (const hex of CHART_ACCENTS_LIGHT) {
      expect({ theme: 'light', hex, bg: 'card', ...checkColorContrast(hex, LIGHT_COLORS.card) }).toMatchObject({ passes: true });
      expect({ theme: 'light', hex, bg: 'background', ...checkColorContrast(hex, LIGHT_COLORS.background) }).toMatchObject({ passes: true });
    }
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
    try {
      (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(
        JSON.stringify({ state: { themeMode: 'system', isDark: true }, version: 0 }),
      );

      const listener = jest.fn();
      const unsub = useThemeStore.subscribe(listener);
      await useThemeStore.persist.rehydrate();
      unsub();

      expect(useThemeStore.getState().themeMode).toBe('system');
      expect(useThemeStore.getState().isDark).toBe(false);
      expect(listener).toHaveBeenCalled();
    } finally {
      schemeSpy.mockRestore();
    }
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
