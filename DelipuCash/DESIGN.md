# DelipuCash UI Design System

Token-driven, WCAG 2.2 AA accessible, adaptive React Native design system aligned with Expo SDK 54, React Native 0.81 (New Architecture / Fabric), Reanimated 4, Material 3 tonal elevation, and Apple HIG 2026 standards.

## Architecture (3-Layer W3C DTCG v2025.10)

1. **Primitive tokens** (`PALETTE` in `utils/theme.ts`, mirrored in `tokens/design-tokens.json`) — raw neutral, brand, emerald, crimson, amber, and sky color ramps, spacing scale (4px base), radii, typography sizes, durations, and breakpoints.
2. **Semantic tokens** (`DARK_COLORS`, `LIGHT_COLORS`, `TEXT_STYLES`, `ANIMATION.spring`) — purpose-driven surface, border, text, status, tab-bar, skeleton, and backdrop roles.
3. **Component tokens & primitives** (`COMPONENT_SIZE`, `components/ui/*`, `components/PrimaryButton.tsx`, `components/FormInput.tsx`, `components/Checkbox.tsx`, `components/PhoneInput.tsx`).

Legacy helpers (`constants/theme.ts`, `hooks/use-theme-color.ts`, `components/themed-text.tsx`, `components/themed-view.tsx`) now derive directly from `@/utils/theme`, eliminating split-brain color drift.

## Theme Mode (`system | light | dark`)

`useThemeStore` persists `themeMode` and `isDark` via AsyncStorage and listens once to `Appearance.addChangeListener` to auto-sync when `themeMode === 'system'`.

- `useTheme()` returns `{ colors, statusBarStyle, isDark, themeMode, setThemeMode }`.
- `useThemeStore((s) => s.isDark)` and `useThemeStore.setState({ isDark })` remain backward-compatible.

## WCAG 2.2 AA Contrast Guarantees

All 30 checked foreground/background and interactive border pairs pass WCAG 2.2 AA (`>= 4.5:1` normal text, `>= 3.0:1` UI boundaries). Enforced by `__tests__/ui/design-system.tokens.test.ts`.

| Role pair | Dark mode | Light mode | Min |
| --- | --- | --- | --- |
| `text` / `background` | 19.06:1 | 19.90:1 | 4.5:1 |
| `textSecondary` / `card` | 8.60:1 | 7.70:1 | 4.5:1 |
| `textMuted` / `card` | 5.90:1 | 5.81:1 | 4.5:1 |
| `primaryText` / `primary` | 4.79:1 | 6.59:1 | 4.5:1 |
| `primaryAccent` / `card` | 5.72:1 | 6.59:1 | 4.5:1 |
| `success` / `card` | 7.76:1 | 5.35:1 | 4.5:1 |
| `error` / `card` | 6.39:1 | 4.83:1 | 4.5:1 |
| `warning` / `card` | 10.60:1 | 5.19:1 | 4.5:1 |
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
