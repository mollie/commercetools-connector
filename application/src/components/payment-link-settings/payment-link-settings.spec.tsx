import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { IntlProvider } from 'react-intl';
import PaymentLinkSettings from './payment-link-settings';
import {
  useCustomObjectsFetcher,
  useCustomObjectDetailsUpdater,
} from '../../hooks/use-custom-objects-connector';
import { useShowNotification } from '@commercetools-frontend/actions-global';
import { useIsAuthorized } from '@commercetools-frontend/permissions';

jest.mock('../../hooks/use-custom-objects-connector', () => ({
  useCustomObjectsFetcher: jest.fn(),
  useCustomObjectDetailsUpdater: jest.fn(),
}));
jest.mock('@commercetools-frontend/actions-global', () => ({
  useShowNotification: jest.fn(),
}));
jest.mock('@commercetools-frontend/permissions', () => ({
  useIsAuthorized: jest.fn(),
}));

const mockExecute = jest.fn();
const mockShowNotification = jest.fn();

const mockSettings = (value?: object) => {
  (useCustomObjectsFetcher as jest.Mock).mockReturnValue({
    loading: false,
    customObjectsPaginatedResult: {
      results: value
        ? [
            {
              id: 'settings-id',
              container: 'sctm-app-settings',
              key: 'payment-link',
              value,
            },
          ]
        : [],
    },
  });
};

const renderComponent = () =>
  render(
    <IntlProvider locale="en">
      <PaymentLinkSettings />
    </IntlProvider>
  );

const validityInput = () =>
  screen.getByTestId('payment-link-validity-days-input') as HTMLInputElement;
const redirectUrlInput = () =>
  screen.getByTestId('payment-link-redirect-url-input') as HTMLInputElement;

describe('PaymentLinkSettings', () => {
  beforeEach(() => {
    mockExecute.mockResolvedValue({});
    (useCustomObjectDetailsUpdater as jest.Mock).mockReturnValue({
      execute: mockExecute,
      loading: false,
    });
    (useShowNotification as jest.Mock).mockReturnValue(mockShowNotification);
    (useIsAuthorized as jest.Mock).mockReturnValue(true);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should read the settings from the settings container', () => {
    mockSettings();

    renderComponent();

    expect(useCustomObjectsFetcher).toHaveBeenCalledWith(
      expect.objectContaining({ container: 'sctm-app-settings' })
    );
  });

  it('should prefill 30 days and an empty redirect URL without saved settings', () => {
    mockSettings();

    renderComponent();

    expect(validityInput().value).toBe('30');
    expect(redirectUrlInput().value).toBe('');
  });

  it('should show the saved settings', () => {
    mockSettings({
      validityDays: 14,
      redirectUrl: 'https://shop.example.com/thanks',
    });

    renderComponent();

    expect(validityInput().value).toBe('14');
    expect(redirectUrlInput().value).toBe('https://shop.example.com/thanks');
  });

  it('should save the settings to the settings custom object', async () => {
    mockSettings();
    renderComponent();

    fireEvent.change(validityInput(), { target: { value: '14' } });
    fireEvent.change(redirectUrlInput(), {
      target: { value: 'https://shop.example.com/thanks' },
    });
    fireEvent.click(screen.getByTestId('payment-link-settings-save'));

    await waitFor(() => expect(mockExecute).toHaveBeenCalledTimes(1));
    expect(mockExecute).toHaveBeenCalledWith({
      container: 'sctm-app-settings',
      key: 'payment-link',
      value: JSON.stringify({
        validityDays: 14,
        redirectUrl: 'https://shop.example.com/thanks',
      }),
    });
    expect(mockShowNotification).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'success' })
    );
  });

  it('should not store an empty redirect URL', async () => {
    mockSettings({
      validityDays: 14,
      redirectUrl: 'https://shop.example.com/thanks',
    });
    renderComponent();

    fireEvent.change(redirectUrlInput(), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('payment-link-settings-save'));

    await waitFor(() => expect(mockExecute).toHaveBeenCalledTimes(1));
    expect(mockExecute).toHaveBeenCalledWith(
      expect.objectContaining({ value: JSON.stringify({ validityDays: 14 }) })
    );
  });

  it('should show validation errors and not save invalid input', async () => {
    mockSettings();
    renderComponent();

    fireEvent.change(validityInput(), { target: { value: '0' } });
    fireEvent.change(redirectUrlInput(), {
      target: { value: 'http://shop.example.com' },
    });
    fireEvent.click(screen.getByTestId('payment-link-settings-save'));

    expect(
      await screen.findByTestId('payment-link-validity-days-error')
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('payment-link-redirect-url-error')
    ).toBeInTheDocument();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it('should show an error notification when saving fails', async () => {
    mockSettings();
    mockExecute.mockRejectedValue(new Error('conflict'));
    renderComponent();

    fireEvent.click(screen.getByTestId('payment-link-settings-save'));

    await waitFor(() =>
      expect(mockShowNotification).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'error' })
      )
    );
  });

  it('should be read-only without the Manage permission', () => {
    (useIsAuthorized as jest.Mock).mockReturnValue(false);
    mockSettings();

    renderComponent();

    expect(validityInput()).toBeDisabled();
    expect(redirectUrlInput()).toBeDisabled();
    expect(
      screen.queryByTestId('payment-link-settings-save')
    ).not.toBeInTheDocument();
  });
});
