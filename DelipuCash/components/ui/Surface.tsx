import React, { memo } from 'react';
import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import {
  BORDER_WIDTH,
  RADIUS,
  SPACING,
  getSurfaceElevation,
  useTheme,
} from '@/utils/theme';

export interface SurfaceProps extends Omit<ViewProps, 'style'> {
  elevation?: 0 | 1 | 2 | 3;
  bordered?: boolean;
  padding?: keyof typeof SPACING;
  radius?: keyof typeof RADIUS;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

export const Surface = memo<SurfaceProps>(({
  elevation = 1,
  bordered = true,
  padding = 'base',
  radius = 'lg',
  style,
  children,
  ...rest
}) => {
  const { colors, isDark } = useTheme();
  const elevationStyle = getSurfaceElevation(elevation, isDark, colors);

  return (
    <View
      style={[
        styles.base,
        elevationStyle,
        {
          padding: SPACING[padding],
          borderRadius: RADIUS[radius],
          borderWidth: bordered && elevation > 0 ? BORDER_WIDTH.thin : BORDER_WIDTH.none,
        },
        style,
      ]}
      {...rest}
    >
      {children}
    </View>
  );
});

Surface.displayName = 'Surface';

const styles = StyleSheet.create({
  base: {
    overflow: 'visible',
  },
});

export default Surface;
