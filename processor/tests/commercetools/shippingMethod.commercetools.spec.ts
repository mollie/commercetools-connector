import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { createApiRoot } from '../../src/client/create.client';
import {
  getShippingMethodsMatchingCart,
  getShippingMethodsMatchingCartLocation,
} from '../../src/commercetools/shippingMethod.commercetools';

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

    it('should query by cart, country and state', async () => {
      const get = mockGet([{ id: 'sm-id' }]);

      expect(await getShippingMethodsMatchingCartLocation('cart-id', 'DE', 'NRW')).toEqual([{ id: 'sm-id' }]);
      expect(get).toHaveBeenCalledWith({
        queryArgs: { cartId: 'cart-id', country: 'DE', state: 'NRW', expand: ['taxCategory'] },
      });
    });

    it('should leave out the state when not given', async () => {
      const get = mockGet([]);

      await getShippingMethodsMatchingCartLocation('cart-id', 'DE');

      expect(get).toHaveBeenCalledWith({ queryArgs: { cartId: 'cart-id', country: 'DE', expand: ['taxCategory'] } });
    });
  });

  describe('getShippingMethodsMatchingCart', () => {
    it('should query by cart', async () => {
      const get = jest
        .fn()
        .mockReturnValue({ execute: jest.fn().mockReturnValue({ body: { results: [{ id: 'sm-id' }] } }) });
      (createApiRoot as jest.Mock).mockReturnValue({
        shippingMethods: jest.fn().mockReturnValue({ matchingCart: jest.fn().mockReturnValue({ get }) }),
      });

      expect(await getShippingMethodsMatchingCart('cart-id')).toEqual([{ id: 'sm-id' }]);
      expect(get).toHaveBeenCalledWith({ queryArgs: { cartId: 'cart-id', expand: ['taxCategory'] } });
    });
  });
});
