import React from 'react';
import { Alert, Text } from 'react-native';
import { renderWithProviders, screen, fireEvent } from '@/test-utils';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { EditProfileModal } from '@/components/profile/EditProfileModal';
import {
  LEGAL_URLS,
  generateVideoShareUrl,
  generateSurveyShareUrl,
  generateReferralShareUrl,
} from '@/utils/share';

jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted' })),
  requestCameraPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted' })),
  launchImageLibraryAsync: jest.fn(() => Promise.resolve({ canceled: true })),
  launchCameraAsync: jest.fn(() => Promise.resolve({ canceled: true })),
  MediaTypeOptions: { Images: 'Images' },
}));

jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: jest.fn(),
  SaveFormat: { JPEG: 'jpeg' },
}));

describe('utils/share canonical URLs', () => {
  it('generates encoded share URLs under the canonical domain', () => {
    expect(generateVideoShareUrl('vid 1/2')).toBe(
      'https://delipucash-latest.vercel.app/video/vid%201%2F2?utm_source=app&utm_medium=share&utm_campaign=video',
    );
    expect(generateSurveyShareUrl('survey id?')).toBe(
      'https://delipucash-latest.vercel.app/survey/survey%20id%3F',
    );
    expect(generateReferralShareUrl('REF 2026+')).toBe(
      'https://delipucash-latest.vercel.app/invite/REF%202026%2B',
    );
    expect(LEGAL_URLS.privacy).toBe('https://mpairwe7.github.io/delipucash_latest/privacy.html');
    expect(LEGAL_URLS.terms).toBe('https://mpairwe7.github.io/delipucash_latest/terms.html');
  });
});

describe('components/ErrorBoundary', () => {
  it('catches child errors, announces fallback alert, invokes onError, and recovers on retry', () => {
    let shouldThrow = true;
    const Boom = () => {
      if (shouldThrow) throw new Error('Simulated crash');
      return <Text>Recovered screen</Text>;
    };
    const onError = jest.fn();
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    try {
      renderWithProviders(
        <ErrorBoundary screenName="TestScreen" onError={onError}>
          <Boom />
        </ErrorBoundary>,
      );

      expect(screen.getByRole('alert')).toBeTruthy();
      expect(screen.getByText('Something went wrong')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
      expect(onError).toHaveBeenCalledTimes(1);

      shouldThrow = false;
      fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
      expect(screen.getByText('Recovered screen')).toBeTruthy();
    } finally {
      consoleSpy.mockRestore();
    }
  });
});

describe('components/profile/EditProfileModal whitespace handling', () => {
  it('does not prompt unsaved changes when closing stored values with trailing whitespace', () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const onClose = jest.fn();
    const onSave = jest.fn(() => Promise.resolve());

    try {
      renderWithProviders(
        <EditProfileModal
          visible
          user={{
            firstName: ' Alice ',
            lastName: ' Doe  ',
            email: 'alice@example.com',
            telephone: ' +256700000001 ',
          }}
          onSave={onSave}
          onClose={onClose}
        />,
      );

      const firstNameInput = screen.getByLabelText('First name');
      fireEvent.changeText(firstNameInput, 'Alicia');
      fireEvent.changeText(firstNameInput, 'Alice');

      fireEvent.press(screen.getByRole('button', { name: /close/i }));
      expect(alertSpy).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      alertSpy.mockRestore();
    }
  });
});
