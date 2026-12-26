import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SPACING, TYPOGRAPHY, useTheme, type ThemeColors } from '@/utils/theme';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';

export type StrengthLevel = 0 | 1 | 2 | 3 | 4 | 5;
export type StrengthLabel = '' | 'Weak' | 'Fair' | 'Good' | 'Strong' | 'Excellent';

export interface PasswordChecks {
  length: boolean;
  lowercase: boolean;
  uppercase: boolean;
  numbers: boolean;
  special: boolean;
}

export interface PasswordStrength {
  level: StrengthLevel;
  label: StrengthLabel;
  color: string;
  checks?: PasswordChecks;
}

export interface PasswordStrengthIndicatorProps {
  password: string;
  showRequirements?: boolean;
  testID?: string;
}

interface PasswordRequirementProps {
  met: boolean;
  text: string;
  colors: ThemeColors;
}

const STRENGTH_LEVELS = [1, 2, 3, 4, 5] as const;
const STRENGTH_BAR_HEIGHT = 4;
const REQUIREMENT_DOT_SIZE = 6;

const PasswordRequirement = memo<PasswordRequirementProps>(({ met, text, colors }) => {
  const color = met ? colors.success : colors.textMuted;
  return (
    <View
      style={styles.requirementRow}
      accessible
      accessibilityLabel={`${met ? 'Met' : 'Not met'}: ${text}`}
    >
      <View style={[styles.requirementDot, { backgroundColor: color }]} />
      <Text
        allowFontScaling
        maxFontSizeMultiplier={FONT_SCALE.body}
        style={[styles.requirementText, { color }]}
      >
        {text}
      </Text>
    </View>
  );
});

PasswordRequirement.displayName = 'PasswordRequirement';

const analyzePassword = (password: string, colors: ThemeColors): PasswordStrength => {
  if (!password) {
    return { level: 0, label: '', color: colors.border };
  }

  const checks: PasswordChecks = {
    length: password.length >= 8,
    lowercase: /[a-z]/.test(password),
    uppercase: /[A-Z]/.test(password),
    numbers: /[0-9]/.test(password),
    special: /[^A-Za-z0-9]/.test(password),
  };

  const score = Object.values(checks).filter(Boolean).length;

  if (score <= 1) {
    return { level: 1, label: 'Weak', color: colors.error, checks };
  }
  if (score <= 2) {
    return { level: 2, label: 'Fair', color: colors.warning, checks };
  }
  if (score <= 3) {
    return { level: 3, label: 'Good', color: colors.info, checks };
  }
  if (score <= 4) {
    return { level: 4, label: 'Strong', color: colors.success, checks };
  }
  return { level: 5, label: 'Excellent', color: colors.success, checks };
};

export const PasswordStrengthIndicator = memo<PasswordStrengthIndicatorProps>(({
  password,
  showRequirements = true,
  testID,
}) => {
  const { colors } = useTheme();

  const strength = useMemo(
    () => analyzePassword(password, colors),
    [password, colors],
  );

  if (!password) return null;

  return (
    <View style={styles.container} testID={testID}>
      <View
        style={styles.barsContainer}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
      >
        {STRENGTH_LEVELS.map((level) => (
          <View
            key={level}
            style={[
              styles.bar,
              {
                backgroundColor:
                  level <= strength.level ? strength.color : colors.border,
              },
            ]}
          />
        ))}
      </View>

      <View style={styles.labelContainer}>
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.label}
          style={[styles.label, { color: strength.color }]}
          accessibilityLiveRegion="polite"
          accessibilityLabel={`Password strength: ${strength.label}`}
        >
          {strength.label}
        </Text>
      </View>

      {showRequirements && strength.checks ? (
        <View style={styles.requirementsContainer}>
          <PasswordRequirement
            met={strength.checks.length}
            text="At least 8 characters"
            colors={colors}
          />
          <PasswordRequirement
            met={strength.checks.lowercase && strength.checks.uppercase}
            text="Upper & lowercase letters"
            colors={colors}
          />
          <PasswordRequirement
            met={strength.checks.numbers}
            text="At least one number"
            colors={colors}
          />
          <PasswordRequirement
            met={strength.checks.special}
            text="At least one special character"
            colors={colors}
          />
        </View>
      ) : null}
    </View>
  );
});

PasswordStrengthIndicator.displayName = 'PasswordStrengthIndicator';

const styles = StyleSheet.create({
  container: {
    marginTop: -SPACING.sm,
    marginBottom: SPACING.base,
  },
  barsContainer: {
    flexDirection: 'row',
    gap: SPACING.xs,
    marginBottom: SPACING.sm,
  },
  bar: {
    flex: 1,
    height: STRENGTH_BAR_HEIGHT,
    borderRadius: STRENGTH_BAR_HEIGHT / 2,
  },
  labelContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  requirementsContainer: {
    marginTop: SPACING.md,
    gap: SPACING.sm - 2,
  },
  requirementRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  requirementDot: {
    width: REQUIREMENT_DOT_SIZE,
    height: REQUIREMENT_DOT_SIZE,
    borderRadius: REQUIREMENT_DOT_SIZE / 2,
    marginRight: SPACING.sm,
  },
  requirementText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
});

export default PasswordStrengthIndicator;
