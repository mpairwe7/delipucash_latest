import React from 'react';
import { AccessibilityInfo, Text, View } from 'react-native';
import { act, render } from '@testing-library/react-native';
import {
  __resetAccessibilityStoreForTests,
  formatPercentageForAccessibility,
  hexToRgb,
  useReducedMotion,
} from '@/utils/accessibility';

function MotionConsumer({ id }: { id: number }) {
  const reduced = useReducedMotion();
  return <Text testID={`consumer-${id}`}>{reduced ? 'reduced' : 'animated'}</Text>;
}

describe('Accessibility singleton store', () => {
  beforeEach(() => {
    __resetAccessibilityStoreForTests();
    jest.restoreAllMocks();
  });

  it('shares a single native listener across 20 concurrent consumers and updates all together', async () => {
    let listenerCallback: ((enabled: boolean) => void) | undefined;
    const remove = jest.fn();

    jest
      .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
      .mockResolvedValue(false);
    const addListenerSpy = jest
      .spyOn(AccessibilityInfo, 'addEventListener')
      .mockImplementation(((event: string, cb: (enabled: boolean) => void) => {
        if (event === 'reduceMotionChanged') {
          listenerCallback = cb;
        }
        return { remove } as unknown as ReturnType<typeof AccessibilityInfo.addEventListener>;
      }) as unknown as typeof AccessibilityInfo.addEventListener);

    const { getByTestId } = render(
      <View>
        {Array.from({ length: 20 }).map((_, idx) => (
          <MotionConsumer key={idx} id={idx} />
        ))}
      </View>,
    );

    expect(addListenerSpy).toHaveBeenCalledTimes(1);
    expect(getByTestId('consumer-0')).toHaveTextContent('animated');
    expect(getByTestId('consumer-19')).toHaveTextContent('animated');

    await act(async () => {
      listenerCallback?.(true);
    });

    expect(getByTestId('consumer-0')).toHaveTextContent('reduced');
    expect(getByTestId('consumer-19')).toHaveTextContent('reduced');
  });

  it('handles 3-digit hex colors and zero-denominator percentages safely', () => {
    expect(hexToRgb('#fff')).toEqual([255, 255, 255]);
    expect(hexToRgb('#09090b')).toEqual([9, 9, 11]);
    expect(formatPercentageForAccessibility(0, 0)).toBe('0 percent complete');
    expect(formatPercentageForAccessibility(3, 4)).toBe('75 percent complete, 3 out of 4');
  });
});
