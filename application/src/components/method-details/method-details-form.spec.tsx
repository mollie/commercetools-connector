import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import MethodDetailsForm from './method-details-form';
import { TMethodObjectValueFormValues } from '../../types';
import { IntlProvider } from 'react-intl';

const mockSubmit = jest.fn();

const initialValues: TMethodObjectValueFormValues = {
  name: { en: 'Test Method' },
  description: { en: 'Test Description' },
  displayOrder: 1,
  id: 'creditcard',
  imageUrl: 'http://example.com/image.png',
  displayCardComponent: true,
  banktransferDueDate: '',
  status: 'active',
};

const renderComponent = (props = {}) => {
  return render(
    <IntlProvider locale="en">
      <MethodDetailsForm
        onSubmit={mockSubmit}
        initialValues={initialValues}
        isReadOnly={false}
        dataLocale="en"
        {...props}
      >
        {({ formElements, iconElements, submitForm }) => (
          <form onSubmit={submitForm}>
            {formElements}
            {iconElements}
            <button type="submit">Submit</button>
          </form>
        )}
      </MethodDetailsForm>
    </IntlProvider>
  );
};

describe('MethodDetailsForm', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test('renders form fields correctly', () => {
    renderComponent();

    expect(screen.getByTestId('name-input-en')).toBeInTheDocument();
    expect(screen.getByTestId('description-input-en')).toBeInTheDocument();
    expect(screen.getByTestId('display-order-input')).toBeInTheDocument();
    expect(screen.getByTestId('image-url-input')).toBeInTheDocument();
    expect(screen.getByTestId('image-preview')).toBeInTheDocument();
    expect(screen.getByTestId('display-card-component')).toBeInTheDocument();
    expect(
      screen.queryByTestId('banktransfer-due-date')
    ).not.toBeInTheDocument();
  });

  describe('manual capture toggle', () => {
    const toggle = () =>
      screen.queryByTestId('manual-capture') as HTMLInputElement | null;

    test('is hidden for methods without manual capture', () => {
      renderComponent({ initialValues: { ...initialValues, id: 'ideal' } });

      expect(toggle()).not.toBeInTheDocument();
    });

    test.each(['riverty', 'billink'])('is on and locked for %s', (methodId) => {
      renderComponent({ initialValues: { ...initialValues, id: methodId } });

      expect(toggle()).toBeChecked();
      expect(toggle()).toBeDisabled();
    });

    test('is off by default and can be switched on', async () => {
      renderComponent();

      expect(toggle()).not.toBeChecked();
      expect(toggle()).toBeEnabled();

      fireEvent.click(toggle() as HTMLInputElement);

      await waitFor(() => expect(toggle()).toBeChecked());
    });

    test('shows the stored value', () => {
      renderComponent({
        initialValues: { ...initialValues, manualCapture: true },
      });

      expect(toggle()).toBeChecked();
    });

    test('is locked when read only', () => {
      renderComponent({ isReadOnly: true });

      expect(toggle()).toBeDisabled();
    });
  });
});
