import { createRequire } from 'node:module';
import { RuleTester, type Linter, type Rule } from 'eslint';
import plugin from '../../eslint-rules/design-system';

const nodeRequire = createRequire(__filename);
const expoFlatConfig = nodeRequire('eslint-config-expo/flat') as Linter.Config[];
const tsParser = expoFlatConfig.find((entry) =>
  String(
    (entry.languageOptions?.parser as { meta?: { name?: string } } | undefined)?.meta?.name ?? '',
  ).includes('typescript-eslint'),
)?.languageOptions?.parser;
if (!tsParser) {
  throw new Error('Could not resolve @typescript-eslint/parser from eslint-config-expo/flat');
}

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const ruleTester = new RuleTester({
  languageOptions: {
    parser: tsParser,
    ecmaVersion: 2022,
    sourceType: 'module',
    parserOptions: {
      ecmaFeatures: { jsx: true },
    },
  },
});

ruleTester.run('design-system/no-unguarded-with-repeat', plugin.rules['no-unguarded-with-repeat'] as Rule.RuleModule, {
  valid: [
    {
      code: `
        import { useEffect } from 'react';
        import { cancelAnimation, withRepeat, withTiming } from 'react-native-reanimated';
        function Comp({ reduceMotion }: { reduceMotion: boolean }) {
          useEffect(() => {
            if (reduceMotion) {
              cancelAnimation(pulse);
              pulse.value = 1;
              return;
            }
            pulse.value = withRepeat(withTiming(1.2), -1, true);
            return () => {
              cancelAnimation(pulse);
            };
          }, [reduceMotion, pulse]);
        }
      `,
    },
    {
      code: `
        import { useLayoutEffect } from 'react';
        import { cancelAnimation, withRepeat, withTiming } from 'react-native-reanimated';
        function Comp({ reduceMotion }: { reduceMotion: boolean }) {
          useLayoutEffect(() => {
            if (reduceMotion) return;
            pulse.value = withRepeat(withTiming(1.2), -1, true) as number;
            return () => {
              cancelAnimation(pulse!);
            };
          }, [reduceMotion, pulse]);
        }
      `,
    },
    {
      code: `
        import React from 'react';
        import * as Reanimated from 'react-native-reanimated';
        function Comp({ isPlaying, reducedMotionEnabled }: { isPlaying: boolean; reducedMotionEnabled: boolean }) {
          React.useEffect(() => {
            if (isPlaying && !reducedMotionEnabled) {
              pulse.value = Reanimated.withRepeat(Reanimated.withTiming(1.2), -1, true);
            }
            return () => Reanimated.cancelAnimation(pulse);
          }, [isPlaying, reducedMotionEnabled, pulse]);
        }
      `,
    },
    {
      code: `
        import { useEffect } from 'react';
        const { withRepeat, cancelAnimation } = require('react-native-reanimated');
        function Comp({ reduceMotion }: { reduceMotion: boolean }) {
          useEffect(() => {
            if (!reduceMotion) {
              ref.current.value = withRepeat(1, -1, true);
            }
            return () => cancelAnimation(ref.current);
          }, [reduceMotion]);
        }
      `,
    },
    {
      code: `
        import { useEffect } from 'react';
        import * as Reanimated from 'react-native-reanimated';
        const { withRepeat, cancelAnimation } = Reanimated;
        function Comp({ reduceMotion }: { reduceMotion: boolean }) {
          useEffect(() => {
            if (reduceMotion) return;
            pulse.value = withRepeat(1, -1, true);
            return () => cancelAnimation(pulse);
          }, [reduceMotion]);
        }
      `,
    },
    {
      code: `
        import { useEffect } from 'react';
        const { withRepeat, cancelAnimation } = Reanimated;
        import * as Reanimated from 'react-native-reanimated';
        function Comp({ reduceMotion }: { reduceMotion: boolean }) {
          useEffect(() => {
            if (reduceMotion) return;
            this.pulse.value = withRepeat(1, -1, true);
            return () => cancelAnimation(this.pulse);
          }, [reduceMotion]);
        }
      `,
    },
    {
      code: `
        import { useEffect } from 'react';
        import * as Reanimated from 'react-native-reanimated';
        function Comp({ reduceMotion }: { reduceMotion: boolean }) {
          useEffect(() => {
            if (reduceMotion) return;
            pulse.value = (Reanimated as any).withRepeat(1, -1, true);
            return () => (Reanimated as any).cancelAnimation(pulse);
          }, [reduceMotion]);
        }
      `,
    },
    {
      code: `
        function withRepeat(value: number) { return value; }
        withRepeat(1);
      `,
    },
  ],
  invalid: [
    {
      code: `
        import { withRepeat, withTiming } from 'react-native-reanimated';
        function Comp() {
          pulse.value = withRepeat(withTiming(1.2), -1, true);
        }
      `,
      errors: [{ messageId: 'outsideEffect' }],
    },
    {
      code: `
        import { useEffect } from 'react';
        import { cancelAnimation, withRepeat, withTiming } from 'react-native-reanimated';
        function Comp({ reduceMotion }: { reduceMotion: boolean }) {
          useEffect(() => {
            if (reduceMotion) {
              pulse.value = withRepeat(withTiming(1.2), -1, true);
            }
            return () => cancelAnimation(pulse);
          }, [reduceMotion]);
        }
      `,
      errors: [{ messageId: 'missingReducedMotion' }],
    },
    {
      code: `
        import { useEffect } from 'react';
        import { cancelAnimation, withRepeat, withTiming } from 'react-native-reanimated';
        function Comp({ reduceMotion }: { reduceMotion: boolean }) {
          useEffect(() => {
            pulse.value = withRepeat(withTiming(1.2), -1, true);
            if (reduceMotion) {}
            return () => cancelAnimation(pulse);
          }, [reduceMotion]);
        }
      `,
      errors: [{ messageId: 'missingReducedMotion' }],
    },
    {
      code: `
        import { useEffect } from 'react';
        import { cancelAnimation, withRepeat, withTiming } from 'react-native-reanimated';
        function Comp({ reduceMotion }: { reduceMotion: boolean }) {
          useEffect(() => {
            if (reduceMotion) return;
            const helper = () => () => cancelAnimation(pulse);
            pulse.value = withRepeat(withTiming(1.2), -1, true);
            return helper;
          }, [reduceMotion]);
        }
      `,
      errors: [{ messageId: 'missingCancelCleanup' }],
    },
    {
      code: `
        import { useEffect } from 'react';
        import { cancelAnimation, withRepeat, withTiming } from 'react-native-reanimated';
        function Comp({ reduceMotion }: { reduceMotion: boolean }) {
          useEffect(() => {
            if (reduceMotion) return;
            pulse.value = withRepeat(withTiming(1.2), -1, true);
            return () => () => cancelAnimation(pulse);
          }, [reduceMotion]);
        }
      `,
      errors: [{ messageId: 'missingCancelCleanup' }],
    },
    {
      code: `
        import { useEffect } from 'react';
        import { cancelAnimation, withRepeat, withTiming } from 'react-native-reanimated';
        function Comp({ reduceMotion, flag }: { reduceMotion: boolean; flag: boolean }) {
          useEffect(() => {
            if (reduceMotion) return;
            pulse.value = withRepeat(withTiming(1.2), -1, true);
            if (flag) return;
            return () => cancelAnimation(pulse);
          }, [reduceMotion, flag]);
        }
      `,
      errors: [{ messageId: 'missingCancelCleanup' }],
    },
    {
      code: `
        import { useEffect } from 'react';
        import { cancelAnimation, withRepeat, withTiming } from 'react-native-reanimated';
        function Comp({ reduceMotion }: { reduceMotion: boolean }) {
          useEffect(() => {
            if (!reduceMotion) {
              pulse.value = withRepeat(withTiming(1.2), -1, true);
              return;
            }
            return () => cancelAnimation(pulse);
          }, [reduceMotion]);
        }
      `,
      errors: [{ messageId: 'missingCancelCleanup' }],
    },
    {
      code: `
        import { useEffect } from 'react';
        import { cancelAnimation, withRepeat, withTiming } from 'react-native-reanimated';
        function Comp({ reduceMotion, enabled }: { reduceMotion: boolean; enabled: boolean }) {
          useEffect(() => {
            if (reduceMotion) return;
            pulse.value = enabled ? withRepeat(withTiming(1.2), -1, true) : 1;
            return () => cancelAnimation(other);
          }, [reduceMotion, enabled]);
        }
      `,
      errors: [{ messageId: 'missingCancelCleanup' }],
    },
    {
      code: `
        import { useEffect } from 'react';
        import { cancelAnimation, withRepeat, withTiming } from 'react-native-reanimated';
        function Comp({ reduceMotion, enabled }: { reduceMotion: boolean; enabled: boolean }) {
          useEffect(() => {
            if (reduceMotion) return;
            pulse.value = withRepeat(withTiming(1.2), -1, true);
            return () => {
              if (enabled) cancelAnimation(pulse);
            };
          }, [reduceMotion, enabled]);
        }
      `,
      errors: [{ messageId: 'missingCancelCleanup' }],
    },
    {
      code: `
        import { useEffect } from 'react';
        import { cancelAnimation, withRepeat, withTiming } from 'react-native-reanimated';
        function Comp({ reduceMotion }: { reduceMotion: boolean }) {
          useEffect(() => {
            if (reduceMotion) return () => cancelAnimation(pulse);
            pulse.value = withRepeat(withTiming(1.2), -1, true);
          }, [reduceMotion]);
        }
      `,
      errors: [{ messageId: 'missingCancelCleanup' }],
    },
    {
      code: `
        import { useEffect } from 'react';
        import { cancelAnimation, withRepeat, withTiming } from 'react-native-reanimated';
        function Comp({ reduceMotion }: { reduceMotion: boolean }) {
          useEffect(() => {
            setTimeout(() => {
              if (!reduceMotion) pulse.value = withRepeat(withTiming(1.2), -1, true);
            }, 100);
            return () => cancelAnimation(pulse);
          }, [reduceMotion]);
        }
      `,
      errors: [{ messageId: 'outsideEffect' }],
    },
  ],
});

ruleTester.run('design-system/modal-reduced-motion-animation', plugin.rules['modal-reduced-motion-animation'] as Rule.RuleModule, {
  valid: [
    { code: '<Modal visible={v} animationType="none" />' },
    { code: '<Modal visible={v} animationType={reduceMotion ? "none" : "slide"} />' },
    { code: '<Modal visible={v} animationType={!reduceMotion ? "slide" : "none"} />' },
    { code: '<Modal visible={v} animationType={reducedMotionEnabled ? "none" : "fade"} />' },
    { code: 'function A({ reduceMotion }) { const mode = "slide"; return <Modal visible={v} animationType={reduceMotion ? "none" : mode} />; } function B() { const mode = "none"; return <Modal visible={v} animationType={mode} />; }' },
    { code: '<Modal visible={v} animationType={(!reduceMotion && "slide") || "none"} />' },
    { code: '<Modal visible={v} />' },
  ],
  invalid: [
    {
      code: '<Modal visible={v} animationType="slide" />',
      errors: [{ messageId: 'hardcoded', data: { value: 'slide' } }],
    },
    {
      code: '<Modal visible={v} animationType={"slide" as const} />',
      errors: [{ messageId: 'hardcoded', data: { value: 'slide' } }],
    },
    {
      code: 'const mode = "slide"; <Modal visible={v} animationType={mode} />',
      errors: [{ messageId: 'hardcoded', data: { value: 'slide' } }],
    },
    {
      code: '<RN.Modal visible={v} animationType="slide" />',
      errors: [{ messageId: 'hardcoded', data: { value: 'slide' } }],
    },
    {
      code: 'import * as RN from "react-native"; const { Modal: RNModal } = RN; <RNModal visible={v} animationType="slide" />;',
      errors: [{ messageId: 'hardcoded', data: { value: 'slide' } }],
    },
    {
      code: '<Modal visible={v} animationType={(!reduceMotion && "slide") || "fade"} />',
      errors: [{ messageId: 'unguarded' }],
    },
    {
      code: '<Modal visible={v} animationType={reduceMotion ? "slide" : "none"} />',
      errors: [{ messageId: 'unguarded' }],
    },
    {
      code: '<Modal visible={v} animationType={reduceMotion ? "fade" : "slide"} />',
      errors: [{ messageId: 'unguarded' }],
    },
    {
      code: '<Modal visible={v} animationType={reduceMotion && "slide"} />',
      errors: [{ messageId: 'unguarded' }],
    },
    {
      code: '<Modal visible={v} animationType={isOpen ? "fade" : "slide"} />',
      errors: [{ messageId: 'unguarded' }],
    },
  ],
});

ruleTester.run('design-system/no-raw-accessibility-listener', plugin.rules['no-raw-accessibility-listener'] as Rule.RuleModule, {
  valid: [
    { code: 'const rm = useReducedMotion();' },
    { code: 'AccessibilityInfo.announceForAccessibility("Saved");' },
    { code: 'AccessibilityInfo.addEventListener("boldTextChanged", fn);' },
    { code: 'function A() { const { addEventListener } = AccessibilityInfo; addEventListener("boldTextChanged", fn); } function B(addEventListener: any) { addEventListener("reduceMotionChanged", fn); }' },
  ],
  invalid: [
    {
      code: 'import { AccessibilityInfo as AI } from "react-native"; AI.isReduceMotionEnabled();',
      errors: [{ messageId: 'forbidden' }],
    },
    {
      code: 'import * as RN from "react-native"; RN.AccessibilityInfo.isScreenReaderEnabled();',
      errors: [{ messageId: 'forbidden' }],
    },
    {
      code: 'const { addEventListener } = AccessibilityInfo; addEventListener("reduceMotionChanged", fn);',
      errors: [{ messageId: 'forbidden' }],
    },
    {
      code: 'import * as RN from "react-native"; const { AccessibilityInfo: AI } = RN; AI.isReduceMotionEnabled();',
      errors: [{ messageId: 'forbidden' }],
    },
    {
      code: 'import * as RN from "react-native"; (RN as any).AccessibilityInfo.isScreenReaderEnabled();',
      errors: [{ messageId: 'forbidden' }],
    },
    {
      code: '({ isReduceMotionEnabled } = AccessibilityInfo);',
      errors: [{ messageId: 'forbidden' }],
    },
    {
      code: '(override ?? AccessibilityInfo).isReduceMotionEnabled();',
      errors: [{ messageId: 'forbidden' }],
    },
    {
      code: 'AccessibilityInfo!.isReduceMotionEnabled();',
      errors: [{ messageId: 'forbidden' }],
    },
    {
      code: 'AccessibilityInfo?.addEventListener?.(`screenReaderChanged`, fn);',
      errors: [{ messageId: 'forbidden' }],
    },
  ],
});
