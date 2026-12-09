import { ShippingMethod, TaxCategory } from '@commercetools/platform-sdk';
import { createApiRoot } from '../client/create.client';

/**
 * Predicates on the shipping address see the address stored on the cart, not the location.
 */
export const getShippingMethodsMatchingCartLocation = async (
  cartId: string,
  country: string,
  state?: string,
): Promise<ShippingMethod[]> => {
  const response = await createApiRoot()
    .shippingMethods()
    .matchingCartLocation()
    .get({
      queryArgs: {
        cartId,
        country,
        ...(state ? { state } : {}),
      },
    })
    .execute();

  return response.body.results;
};

export const getShippingMethodsMatchingCart = async (cartId: string): Promise<ShippingMethod[]> => {
  const response = await createApiRoot().shippingMethods().matchingCart().get({ queryArgs: { cartId } }).execute();

  return response.body.results;
};

export const getTaxCategoryById = async (id: string): Promise<TaxCategory> => {
  const response = await createApiRoot().taxCategories().withId({ ID: id }).get().execute();

  return response.body;
};
