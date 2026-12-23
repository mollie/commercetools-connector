import { Cart, CartUpdateAction } from '@commercetools/platform-sdk';
import { createApiRoot } from '../client/create.client';
import CustomError from '../errors/custom.error';
import { logger } from '../utils/logger.utils';

const queryCartsByPayment = async (paymentId: string, expandPayments: boolean): Promise<Cart[]> => {
  const carts = await createApiRoot()
    .carts()
    .get({
      queryArgs: {
        where: `paymentInfo(payments(id= "${paymentId}"))`,
        ...(expandPayments ? { expand: ['paymentInfo.payments[*]'] } : {}),
      },
    })
    .execute();

  return carts.body.results;
};

export const getCartFromPayment = async (paymentId: string, options?: { expandPayments?: boolean }) => {
  const results = await queryCartsByPayment(paymentId, options?.expandPayments ?? false);
  if (results.length !== 1) {
    logger.error('There is no cart which attached this target payment');

    throw new CustomError(400, 'There is no cart which attached this target payment');
  }

  logger.info(`Found cart with id ${results[0].id}`);

  return results[0];
};

export const findCartWithPayments = async (paymentId: string): Promise<Cart | undefined> => {
  const results = await queryCartsByPayment(paymentId, true);

  return results.length === 1 ? results[0] : undefined;
};

export const updateCart = async (cart: Cart, updateActions: CartUpdateAction[]) => {
  const response = await createApiRoot()
    .carts()
    .withId({ ID: cart.id })
    .post({
      body: {
        version: cart.version,
        actions: updateActions,
      },
    })
    .execute();

  const { body: cartObject } = response;

  return cartObject;
};
