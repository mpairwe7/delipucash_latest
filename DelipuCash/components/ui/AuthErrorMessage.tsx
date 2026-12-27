import React, { memo, useEffect } from "react";
import { View, Text, StyleSheet, Platform } from "react-native";
import * as Haptics from "@/utils/haptics";
import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  BORDER_WIDTH,
  withAlpha,
} from "@/utils/theme";
import { FONT_SCALE } from "@/hooks/useResponsiveLayout";
import { announce } from "@/utils/accessibility";
import { SUBTLE_BADGE_TEXT } from "./Badge";

export interface AuthErrorMessageProps {
  message: string;
  icon?: React.ReactNode;
}

export const AuthErrorMessage = memo<AuthErrorMessageProps>(
  ({ message, icon }) => {
    const { colors, isDark } = useTheme();
    const textColor = isDark ? SUBTLE_BADGE_TEXT.dark.error : colors.error;

    useEffect(() => {
      if (!message) return;
      if (Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      }
      if (Platform.OS === "ios") {
        announce(message);
      }
    }, [message]);

    return (
      <View
        style={[
          styles.container,
          icon ? styles.containerWithIcon : undefined,
          {
            backgroundColor: colors.errorSubtle,
            borderColor: withAlpha(colors.error, 0.3),
          },
        ]}
        accessible
        accessibilityRole="alert"
        accessibilityLiveRegion="assertive"
      >
        {icon && icon}
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.body}
          style={[
            styles.text,
            icon ? styles.textWithIcon : undefined,
            { color: textColor },
          ]}
        >
          {message}
        </Text>
      </View>
    );
  }
);

AuthErrorMessage.displayName = "AuthErrorMessage";

const styles = StyleSheet.create({
  container: {
    borderRadius: RADIUS.lg,
    padding: SPACING.base,
    marginBottom: SPACING.lg,
    borderWidth: BORDER_WIDTH.thin,
  },
  containerWithIcon: {
    flexDirection: "row",
    alignItems: "center",
  },
  text: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    textAlign: "center",
  },
  textWithIcon: {
    flex: 1,
    textAlign: "left",
  },
});

export default AuthErrorMessage;
