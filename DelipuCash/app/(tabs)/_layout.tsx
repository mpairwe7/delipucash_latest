import { useTheme, TYPOGRAPHY } from '@/utils/theme';
import { useAuthStore } from '@/utils/auth/store';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { useReducedMotion } from '@/utils/accessibility';
import { Redirect, Tabs } from 'expo-router';
import {
  BarChart2,
  Home,
  LucideIcon,
  MessageSquare,
  User,
  Video,
} from 'lucide-react-native';
import React, { useEffect } from 'react';
import { StyleSheet, View, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ScreenOrientation from 'expo-screen-orientation';

interface TabIconProps {
  Icon: LucideIcon;
  focused: boolean;
  color: string;
  iconSize?: number;
  reduceMotion?: boolean;
}

const TabIcon: React.FC<TabIconProps> = ({
  Icon,
  focused,
  color,
  iconSize = 24,
  reduceMotion = false,
}) => (
  <View
    style={[
      styles.iconContainer,
      focused && !reduceMotion && styles.iconContainerFocused,
    ]}
  >
    <Icon size={iconSize} color={color} strokeWidth={focused ? 2 : 1.5} />
  </View>
);

interface TabConfig {
  name: string;
  title: string;
  icon: LucideIcon;
}

const tabs: TabConfig[] = [
  { name: 'home-redesigned', title: 'Home', icon: Home },
  { name: 'questions-new', title: 'Questions', icon: MessageSquare },
  { name: 'videos-new', title: 'Videos', icon: Video },
  { name: 'surveys-new', title: 'Surveys', icon: BarChart2 },
  { name: 'profile-new', title: 'Profile', icon: User },
];

export default function TabLayout(): React.ReactElement {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { isTablet, fontScale } = useResponsiveLayout();
  const reduceMotion = useReducedMotion();
  const isReady = useAuthStore((s) => s.isReady);
  const auth = useAuthStore((s) => s.auth);

  const iconSize = isTablet ? 26 : 24;
  const labelFontSize = isTablet ? TYPOGRAPHY.fontSize.base : TYPOGRAPHY.fontSize.sm;
  const bottomInset = insets.bottom || 8;
  const tabBarMinHeight =
    (fontScale > 1.3 ? 68 : 60) + bottomInset;

  useEffect(() => {
    if (Platform.OS !== 'web') {
      if (isTablet) {
        ScreenOrientation.unlockAsync().catch((err) =>
          console.warn('Failed to unlock orientation on tablet:', err),
        );
      } else {
        ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(
          (err) => console.warn('Failed to lock portrait in tabs:', err),
        );
      }
    }
  }, [isTablet]);

  if (isReady && !auth) {
    return <Redirect href="/(auth)/login" />;
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.tabActive,
        tabBarInactiveTintColor: colors.tabInactive,
        tabBarAllowFontScaling: true,
        tabBarPosition: isTablet ? 'left' : 'bottom',
        tabBarStyle: isTablet
          ? {
              backgroundColor: colors.tabBackground,
              borderRightColor: colors.border,
              borderRightWidth: 1,
              width: 84 + insets.left,
              paddingLeft: insets.left,
              paddingTop: insets.top + 8,
              paddingBottom: insets.bottom + 8,
            }
          : {
              backgroundColor: colors.tabBackground,
              borderTopColor: colors.border,
              borderTopWidth: 1,
              paddingTop: 8,
              paddingBottom: bottomInset,
              minHeight: tabBarMinHeight,
            },
        tabBarLabelStyle: {
          fontFamily: TYPOGRAPHY.fontFamily.medium,
          fontSize: labelFontSize,
          marginTop: 4,
          maxWidth: isTablet ? 80 : undefined,
        },
        tabBarItemStyle: {
          minHeight: 48,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          href: null,
        }}
      />
      {tabs.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarIcon: ({ focused, color }) => (
              <TabIcon
                Icon={tab.icon}
                focused={focused}
                color={color}
                iconSize={iconSize}
                reduceMotion={reduceMotion}
              />
            ),
          }}
        />
      ))}
      <Tabs.Screen
        name="transactions"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="withdraw"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="explore"
        options={{
          href: null,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  iconContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconContainerFocused: {
    transform: [{ scale: 1.05 }],
  },
});
