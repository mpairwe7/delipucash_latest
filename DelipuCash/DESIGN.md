# DelipuCash UI Design System

Token-driven, WCAG 2.2 AA accessible, adaptive React Native design system aligned with Expo SDK 54, React Native 0.81 (New Architecture / Fabric), Reanimated 4, Material 3 tonal elevation, and Apple HIG 2026 standards.

## Architecture (3-Layer W3C DTCG v2025.10)

1. **Primitive tokens** (`PALETTE` in `utils/theme.ts`, mirrored in `tokens/design-tokens.json`) — raw neutral, brand, emerald, crimson, amber, and sky color ramps, spacing scale (4px base), radii, typography sizes, durations, and breakpoints.
2. **Semantic tokens** (`DARK_COLORS`, `LIGHT_COLORS`, `TEXT_STYLES`, `ANIMATION.spring`) — purpose-driven surface, border, text, status, tab-bar, skeleton, and backdrop roles.
3. **Component tokens & primitives** (`COMPONENT_SIZE`, `SUBTLE_BADGE_TEXT` mirrored under `component.badge.subtleText`, `components/ui/*`, `components/PrimaryButton.tsx`, `components/FormInput.tsx`, `components/Checkbox.tsx`, `components/PhoneInput.tsx`).

All literal color values in `tokens/design-tokens.json` (including shadow colors and `component.badge.subtleText`) conform strictly to the **W3C DTCG v2025.10 Color Module** (`$schema`: `https://www.designtokens.org/schemas/2025.10/format.json`; `{ colorSpace: "srgb", components: [r, g, b], hex: "#RRGGBB" }`, with optional `alpha` when `< 1`).

Legacy helpers (`constants/theme.ts`, `hooks/use-theme-color.ts`, `hooks/use-color-scheme.ts`, `hooks/use-color-scheme.web.ts`, `components/themed-text.tsx`, `components/themed-view.tsx`) now derive directly from `@/utils/theme`, eliminating split-brain color drift.

## Enforced Static Invariants

Automated regression tests in `__tests__/ui/design-system.tokens.test.ts` guarantee across `app/` and `components/`:
- `0` imports of `useReducedMotion` from `react-native-reanimated` (all components use the singleton `@/utils/accessibility` store)
- `0` imports from deprecated `@/utils/responsive`
- `0` static `Dimensions.get(` calls (use `useWindowDimensions()` or `useResponsiveLayout()`)
- `0` `useNativeDriver: false` animations
- `0` `allowFontScaling={false}` overrides
- `0` legacy `Animated.loop(` calls
- `0` raw `AccessibilityInfo.isReduceMotionEnabled` / `isScreenReaderEnabled` / `addEventListener('reduceMotionChanged' | 'screenReaderChanged')` listeners (use `@/utils/accessibility` hooks)
- `0` hardcoded `animationType="slide" | "fade"` string literals (guard with `useReducedMotion() ? 'none' : ...`)
- `0` imports from deprecated `@/constants/theme`
- `0` `withRepeat(` files missing `cancelAnimation` or `useReducedMotion` (file-level check on comment-stripped source)

Additionally, three custom AST ESLint rules in `eslint-rules/design-system.js` (wired into `eslint.config.js` for `app/`, `components/`, `hooks/`, `services/`, `store/`, and `utils/`, with `utils/accessibility.ts` exempt from `no-raw-accessibility-listener`) enforce per-call-site invariants as errors:
- `design-system/no-unguarded-with-repeat` — tracks `react-native-reanimated` imports/requires (including aliases and namespace destructuring) and requires every `withRepeat()` to sit directly inside `useEffect`/`useLayoutEffect`, be gated by an enclosing or earlier early-return reduced-motion check (rejecting inverted guards), and return a trailing cleanup calling `cancelAnimation(target)` on the same shared value (unwrapping TypeScript assertions).
- `design-system/modal-reduced-motion-animation` — tracks `Modal` imports/requires (plus `<RN.Modal>`) and local `const` string literals, forbids hardcoded `"slide"`/`"fade"` (including TS assertions), and requires dynamic conditionals/logicals using `"slide"`/`"fade"` to yield non-animated values when reduced motion is enabled.
- `design-system/no-raw-accessibility-listener` — tracks `AccessibilityInfo` imports/requires (including aliases, `RN.AccessibilityInfo`, TS assertions, and destructured `addEventListener`) and forbids raw `isReduceMotionEnabled` / `isScreenReaderEnabled` access and `addEventListener('reduceMotionChanged' | 'screenReaderChanged')`.

## Theme Mode (`system | light | dark`)

`useThemeStore` persists `themeMode` and `isDark` via AsyncStorage and listens once to `Appearance.addChangeListener` to auto-sync when `themeMode === 'system'`.

- `useTheme()` returns `{ colors, statusBarStyle, isDark, themeMode, setThemeMode }`.
- `useThemeStore((s) => s.isDark)` and `useThemeStore.setState({ isDark })` remain backward-compatible.

## WCAG 2.2 AA Contrast Guarantees

All checked semantic text pairs (`text`, `textSecondary`, `textMuted`, `primaryAccent`, `success`, `error`, `warning`, `info` on `background`, `card`, `surfaceSubtle`, and `surfaceHighest`) pass WCAG 2.2 AA (`>= 4.5:1`), and interactive boundary tokens (`primary`, `borderStrong`) pass SC 1.4.11 (`>= 3.0:1`) on `background` and `card`. Enforced by `__tests__/ui/design-system.tokens.test.ts`.

| Role pair | Dark mode | Light mode | Min |
| --- | --- | --- | --- |
| `text` / `background` | 19.06:1 | 19.90:1 | 4.5:1 |
| `textSecondary` / `card` | 8.60:1 | 7.70:1 | 4.5:1 |
| `textMuted` / `card` | 5.90:1 | 5.81:1 | 4.5:1 |
| `primaryText` / `primary` | 4.79:1 | 6.59:1 | 4.5:1 |
| `primaryAccent` / `card` | 5.72:1 | 6.59:1 | 4.5:1 |
| `success` / `card` | 7.76:1 | 8.13:1 | 4.5:1 |
| `error` / `card` | 6.39:1 | 6.47:1 | 4.5:1 |
| `warning` / `card` | 10.60:1 | 8.06:1 | 4.5:1 |
| `info` / `card` | 6.96:1 | 6.70:1 | 4.5:1 |
| `tabInactive` / `tabBackground` | 6.64:1 | 5.81:1 | 4.5:1 |
| `borderStrong` / `card` | 3.04:1 | 4.46:1 | 3.0:1 |

## Dark-Mode Tonal Elevation

Use `getSurfaceElevation(level, isDark, colors)` or `<Surface elevation={0 | 1 | 2 | 3}>`:
- Dark mode steps surface luminance (`#09090B` → `#121216` → `#18181D` → `#222229`) with subtle `#2E2E38` borders instead of muddy black drop shadows.
- Light mode pairs `#FFFFFF` surfaces with soft elevation shadows (`SHADOWS.sm`/`md`/`lg`).

## Dynamic Type & Touch Targets

- Never set `allowFontScaling={false}`.
- Use `FONT_SCALE` from `hooks/useResponsiveLayout.ts`: `body: 1.75`, `heading: 1.5`, `label: 1.4`, `button: 1.35`, `chrome: 1.3`, `a11y: 2.0`.
- Prefer `minHeight` over fixed `height` on text-bearing containers.
- Enforce `48×48dp` interactive targets via `minHeight`/`minWidth` or `getHitSlop(width, height)`.
- Use `fontVariant: ['tabular-nums']` (`TEXT_STYLES.numeric` or `<Typography tabularNums>`) for balances, prices, counters, and timers.

## Singleton Accessibility Store

`utils/accessibility.ts` uses `useSyncExternalStore` so any number of mounted components share a single native `AccessibilityInfo` listener per setting (screen reader, reduce motion, bold text, grayscale, invert colors). All animations honor `useReducedMotion()`.

## Responsive Window Size Classes

`useResponsiveLayout()` exposes Material 3 / Apple HIG window size classes driven reactively by `useWindowDimensions()`:

| Class | Width | Typical device | Layout defaults |
| --- | --- | --- | --- |
| `compact` | `< 600dp` | Phones, folded foldables, narrow split-screen | 1 column, bottom tabs |
| `medium` | `600–839dp` | Unfolded foldables, small tablets portrait | 1–2 columns, rail at `>= 768dp` |
| `expanded` | `>= 840dp` | Tablets landscape, desktop web | 2–3 columns, left rail, constrained sheets/modals |

## Core Primitives

- `PrimaryButton` (`components/PrimaryButton.tsx`) — variants: `primary | secondary | tonal | outline | ghost | danger`
- `FormInput` (`components/FormInput.tsx`) — Reanimated focus border, helper/error live regions, 48dp password toggle
- `Checkbox` (`components/Checkbox.tsx`) — accessible checkbox with 48dp touch area and live error feedback
- `PhoneInput` (`components/PhoneInput.tsx`) — country picker modal with safe-area padding and Reanimated focus
- `IconButton` (`components/ui/IconButton.tsx`) — variants: `ghost | filled | tonal | outline | transparent`, automatic `hitSlop`
- `ProgressBar` (`components/ui/ProgressBar.tsx`) — UI-thread `scaleX`, ref-safe seek `PanResponder`, `adjustable` a11y role
- `ScreenWrapper` (`components/ui/ScreenWrapper.tsx`) — edge-to-edge safe areas, optional `constrainWidth`
- `ToastProvider` / `useToast` (`components/ui/Toast.tsx`) — swipe-dismiss, reduced-motion, cleanup-safe timer
- `FloatingActionButton` (`components/ui/FloatingActionButton.tsx`) — Reanimated menu, backdrop close, centered pulse ring
- `Skeleton` / `SkeletonGroup` (`components/ui/Skeleton.tsx`) — single canonical shimmer engine
- `Surface` (`components/ui/Surface.tsx`) — tonal elevation container
- `Typography` (`components/ui/Typography.tsx`) — semantic text + tabular numerals
- `Badge` (`components/ui/Badge.tsx`) — WCAG AA subtle/solid status pills
- `Divider` (`components/ui/Divider.tsx`) — hairline horizontal/vertical separator
- `AuthErrorMessage` (`components/ui/AuthErrorMessage.tsx`) — accessible alert banner using `errorSubtle`, haptic feedback, and dynamic type
- `SurveyCharts` (`components/ui/SurveyCharts.tsx`) — `BarChart`, `PieChart`, `RatingDisplay`, `BooleanChart`, `MiniLineChart`, `StatCard`, and `WordCloud` with WCAG-checked accent palettes and `tabular-nums`
