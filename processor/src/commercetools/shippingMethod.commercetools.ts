import { ShippingMethod } from '@commercetools/platform-sdk';
import { createApiRoot } from '../client/create.client';

const EXPAND = ['taxCategory'];

/**
 * Zones are matched against the given country. Shipping method predicates on `shippingAddress`
 * are still evaluated against the address stored on the cart, not against the given country.
 */
export const getShippingMethodsMatchingCartLocation = async (
  cartId: string,
  country: string,
): Promise<ShippingMethod[]> => {
  const response = await createApiRoot()
    .shippingMethods()
    .matchingCartLocation()
    .get({
      queryArgs: { cartId, country, expand: EXPAND },
    })
    .execute();

  return response.body.results;
};

export const getShippingMethodsMatchingCart = async (cartId: string): Promise<ShippingMethod[]> => {
  const response = await createApiRoot()
    .shippingMethods()
    .matchingCart()
    .get({ queryArgs: { cartId, expand: EXPAND } })
    .execute();

  return response.body.results;
};
