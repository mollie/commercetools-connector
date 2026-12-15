import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { createApiRoot } from '../../src/client/create.client';
import { getShippingMethodsMatchingCartLocation } from '../../src/commercetools/shippingMethod.commercetools';

jest.mock('../../src/client/create.client', () => ({
  createApiRoot: jest.fn(),
}));

describe('Test shippingMethod.commercetools.ts', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('getShippingMethodsMatchingCartLocation', () => {
    const mockGet = (results: unknown[]) => {
      const get = jest.fn().mockReturnValue({ execute: jest.fn().mockReturnValue({ body: { results } }) });
      (createApiRoot as jest.Mock).mockReturnValue({
        shippingMethods: jest.fn().mockReturnValue({ matchingCartLocation: jest.fn().mockReturnValue({ get }) }),
      });
      return get;
    };

    it('should query by cart and country', async () => {
      const get = mockGet([{ id: 'sm-id' }]);

      expect(await getShippingMethodsMatchingCartLocation('cart-id', 'DE')).toEqual([{ id: 'sm-id' }]);
      expect(get).toHaveBeenCalledWith({ queryArgs: { cartId: 'cart-id', country: 'DE', expand: ['taxCategory'] } });
    });
  });
});
