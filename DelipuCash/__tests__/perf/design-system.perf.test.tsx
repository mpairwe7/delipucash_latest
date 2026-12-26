import React from 'react';
import { View } from 'react-native';
import { fireEvent } from '@testing-library/react-native';
import { renderWithProfiler } from '@/test-utils';
import { PrimaryButton } from '@/components/PrimaryButton';
import { FormInput } from '@/components/FormInput';
import { NotificationItem } from '@/components/notifications/NotificationItem';
import { NotificationPriority, NotificationType } from '@/types';
import { useReducedMotion } from '@/utils/accessibility';

function MotionProbe() {
  const reduced = useReducedMotion();
  return <View accessibilityLabel={reduced ? 'reduced' : 'animated'} />;
}

describe('Design System Performance Guards', () => {
  it('keeps PrimaryButton press commit count minimal', () => {
    const onPress = jest.fn();
    const { profiler, getByTestId } = renderWithProfiler(
      <PrimaryButton title="Pay" onPress={onPress} testID="btn" />,
    );
    const afterMount = profiler.commits;
    fireEvent.press(getByTestId('btn'));
    expect(profiler.commits - afterMount).toBeLessThanOrEqual(1);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('keeps FormInput controlled mount cost bounded', () => {
    const { profiler } = renderWithProfiler(
      <FormInput label="Email" value="test@example.com" onChangeText={jest.fn()} />,
    );
    expect(profiler.commits).toBeLessThanOrEqual(2);
  });

  it('keeps NotificationItem mount cost bounded', () => {
    const { profiler } = renderWithProfiler(
      <NotificationItem
        notification={{
          id: 'n-1',
          userId: 'u-1',
          title: 'Payment received',
          body: 'UGX 5,000 credited',
          type: NotificationType.PAYMENT_SUCCESS,
          category: 'payments',
          priority: NotificationPriority.MEDIUM,
          icon: null,
          imageUrl: null,
          actionUrl: null,
          actionText: null,
          metadata: null,
          read: false,
          readAt: null,
          archived: false,
          archivedAt: null,
          delivered: true,
          deliveredAt: null,
          expiresAt: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }}
      />,
    );
    expect(profiler.commits).toBeLessThanOrEqual(2);
  });

  it('mounts 10 useReducedMotion probes without extra commit storms', () => {
    const { profiler } = renderWithProfiler(
      <View>
        {Array.from({ length: 10 }).map((_, idx) => (
          <MotionProbe key={idx} />
        ))}
      </View>,
    );
    expect(profiler.commits).toBeLessThanOrEqual(2);
  });
});
