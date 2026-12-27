import React, { memo } from 'react';
import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '@/utils/theme';

export interface DividerProps {
  orientation?: 'horizontal' | 'vertical';
  inset?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export const Divider = memo<DividerProps>(({
  orientation = 'horizontal',
  inset = 0,
  color,
  style,
  testID,
}) => {
  const { colors } = useTheme();
  const resolvedColor = color ?? colors.border;

  return (
    <View
      style={[
        orientation === 'horizontal'
          ? [styles.horizontal, { marginLeft: inset, backgroundColor: resolvedColor }]
          : [styles.vertical, { marginTop: inset, backgroundColor: resolvedColor }],
        style,
      ]}
      accessible={false}
      importantForAccessibility="no"
      testID={testID}
    />
  );
});

Divider.displayName = 'Divider';

const styles = StyleSheet.create({
  horizontal: {
    height: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
  },
  vertical: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
  },
});

export default Divider;
