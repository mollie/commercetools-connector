import { describe, test, expect, jest } from '@jest/globals';
import { readConfiguration } from '../../src/utils/config.utils';

const mockSetupPaymentSDK = jest.fn((options: unknown) => options);
jest.mock('@commercetools/connect-payments-sdk', () => ({
  setupPaymentSDK: (options: unknown) => mockSetupPaymentSDK(options),
}));

const loadPaymentSdk = () => jest.isolateModules(() => require('../../src/sdk/payment.sdk'));

describe('Test payment.sdk.ts', () => {
  test('should set up the payment SDK with the region based commercetools URLs', () => {
    const { projectKey, clientId, clientSecret, region } = readConfiguration().commerceTools;

    loadPaymentSdk();

    expect(mockSetupPaymentSDK).toHaveBeenCalledTimes(1);
    expect(mockSetupPaymentSDK).toHaveBeenCalledWith(
      expect.objectContaining({
        projectKey,
        clientId,
        clientSecret,
        authUrl: `https://auth.${region}.commercetools.com`,
        apiUrl: `https://api.${region}.commercetools.com`,
        sessionUrl: `https://session.${region}.commercetools.com`,
        checkoutUrl: `https://checkout.${region}.commercetools.com`,
        jwksUrl: `https://mc-api.${region}.commercetools.com/.well-known/jwks.json`,
        jwtIssuer: `https://mc-api.${region}.commercetools.com`,
      }),
    );
  });

  test('should provide an empty request context', () => {
    loadPaymentSdk();

    const [{ getContextFn }] = mockSetupPaymentSDK.mock.calls[0] as [{ getContextFn: () => unknown }];

    expect(getContextFn()).toEqual({ correlationId: '', requestId: '' });
  });
});
