import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import AvailabilityDetails, { generatePricingConstraints } from './details';
import { TMethodObjectValueFormValues } from '../../../types';
import { IntlProvider } from 'react-intl';
import { MemoryRouter } from 'react-router';

jest.mock('../../../hooks/use-custom-objects-connector', () => ({
  useCustomObjectDetailsUpdater: jest.fn(),
}));

jest.mock('@commercetools-frontend/application-shell-connectors', () => ({
  useApplicationContext: jest.fn().mockReturnValue({
    dataLocale: 'de-DE',
    projectCountries: [
      'GB',
      'DE',
      'PL',
      'CH',
      'IT',
      'NL',
      'AT',
      'ES',
      'BE',
      'FR',
      'PT',
    ],
    projectCurrencies: ['EUR', 'GBP', 'PLN', 'CHF'],
    projectLanguages: [
      'en-GB',
      'de-DE',
      'pl-PL',
      'fr-FR',
      'de-CH',
      'nl-NL',
      'de-BE',
      'es-ES',
      'de-AT',
      'pt-PT',
      'it-IT',
    ],
  }),
}));

jest.mock('@commercetools-frontend/actions-global', () => ({
  useShowNotification: jest.fn(),
}));

const initialValues: TMethodObjectValueFormValues = {
  name: { en: 'Test Method', de: 'Test Methode' },
  description: { en: 'Test Description', de: 'Test Beschreibung' },
  displayOrder: 1,
  id: 'creditcard',
  imageUrl: 'http://example.com/image.png',

  pricingConstraints: [
    {
      currencyCode: 'EUR',
      countryCode: 'DE',
      minAmount: 333,
      maxAmount: 999,
    },
  ],
  status: 'active',
};

const renderComponent = (props = {}) => {
  return render(
    <MemoryRouter>
      <IntlProvider locale="en">
        <AvailabilityDetails
          method={{
            id: 'creditcard',
            container: 'availability',
            key: 'creditcard',
            value: initialValues as unknown as string,
          }}
          formModalState={{ isModalOpen: true, closeModal: jest.fn() }}
          {...props}
        />
      </IntlProvider>
    </MemoryRouter>
  );
};

describe('AvailabilityDetails', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test('renders form fields correctly', async () => {
    renderComponent();

    expect(
      await screen.findByTestId('availability-revert-button')
    ).toBeInTheDocument();
    expect(screen.getByTestId('availability-save-button')).toBeInTheDocument();
    expect(
      screen.getByTestId('availability-delete-button')
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('money-field-surchargeCost--fixedAmount')
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('money-field-surchargeCost--percentageAmount')
    ).toBeInTheDocument();
    expect(screen.getByTestId('select-country')).toBeInTheDocument();
    expect(screen.getByTestId('select-currency')).toBeInTheDocument();
    expect(screen.getByTestId('money-field-minAmount')).toBeInTheDocument();
    expect(screen.getByTestId('money-field-maxAmount')).toBeInTheDocument();
    expect(
      screen.queryByTestId('surcharge-restriction')
    ).not.toBeInTheDocument();
  });

  const renderMethod = (methodId: string, countryCode: string) =>
    renderComponent({
      method: {
        id: methodId,
        container: 'availability',
        key: methodId,
        value: { ...initialValues, id: methodId } as unknown as string,
      },
      identifier: { countryCode, currencyCode: 'EUR' },
    });

  test.each(['riverty', 'billink'])(
    'hides the surcharge inputs for %s in NL',
    async (methodId) => {
      renderMethod(methodId, 'NL');

      expect(
        await screen.findByTestId('surcharge-restriction')
      ).toBeInTheDocument();
      expect(
        screen.queryByTestId('money-field-surchargeCost--fixedAmount')
      ).not.toBeInTheDocument();
    }
  );

  test('shows the surcharge inputs for riverty outside NL', async () => {
    renderMethod('riverty', 'DE');

    expect(
      await screen.findByTestId('money-field-surchargeCost--fixedAmount')
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('surcharge-restriction')
    ).not.toBeInTheDocument();
  });
});

describe('generatePricingConstraints', () => {
  const formValues = {
    NL: {
      EUR: {
        minAmount: '5',
        maxAmount: '',
        surchargeCost: { percentageAmount: 2, fixedAmount: '1' },
      },
    },
    DE: {
      EUR: {
        minAmount: '5',
        maxAmount: '',
        surchargeCost: { percentageAmount: 2, fixedAmount: '1' },
      },
    },
  };

  test.each(['riverty', 'billink'])(
    'stores no surcharge for %s in NL, also when one was saved earlier',
    (methodId) => {
      const constraints = generatePricingConstraints(methodId, formValues);

      expect(constraints).toContainEqual(
        expect.objectContaining({
          countryCode: 'NL',
          minAmount: 5,
          surchargeCost: { percentageAmount: 0, fixedAmount: 0 },
        })
      );
      expect(constraints).toContainEqual(
        expect.objectContaining({
          countryCode: 'DE',
          surchargeCost: { percentageAmount: 2, fixedAmount: 1 },
        })
      );
    }
  );

  test('keeps the surcharge in NL for other methods', () => {
    expect(generatePricingConstraints('creditcard', formValues)).toContainEqual(
      expect.objectContaining({
        countryCode: 'NL',
        surchargeCost: { percentageAmount: 2, fixedAmount: 1 },
      })
    );
  });
});
