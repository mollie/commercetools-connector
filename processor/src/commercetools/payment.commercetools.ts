import { Payment, PaymentUpdateAction } from '@commercetools/platform-sdk';
import { logger } from '../utils/logger.utils';
import { toErrorLog } from '../utils/error.utils';
import CustomError from '../errors/custom.error';
import { createApiRoot } from '../client/create.client';

export const findPaymentsByMolliePaymentId = async (molliePaymentId: string): Promise<Payment[]> => {
  const payments = await createApiRoot()
    .payments()
    .get({
      queryArgs: {
        where: `transactions(interactionId="${molliePaymentId}")`,
      },
    })
    .execute();

  return payments.body.results;
};

export const getSinglePayment = (results: Payment[]): Payment => {
  if (results.length !== 1) {
    logger.error('There is not any assigned payment');
    throw new CustomError(400, 'Bad request: There is not any assigned payment');
  }

  logger.info(`Found payment with id ${results[0].id}`);

  return results[0];
};

export async function updatePayment(payment: Payment, updateActions: PaymentUpdateAction[]): Promise<Payment> {
  try {
    const response = await createApiRoot()
      .payments()
      .withId({ ID: payment.id })
      .post({
        body: {
          version: payment.version,
          actions: updateActions,
        },
      })
      .execute();
    const { body: paymentObject } = response;

    return paymentObject;
  } catch (error: any) {
    logger.error('Error in updatePayment', toErrorLog(error));

    throw new CustomError(error.status, error.message);
  }
}

export const getPaymentById = async (paymentId: string): Promise<Payment | undefined> => {
  try {
    const response = await createApiRoot().payments().withId({ ID: paymentId }).get().execute();

    return response.body;
  } catch (error: any) {
    if (error?.statusCode === 404 || error?.status === 404) {
      logger.warn(`SCTM - getPaymentById - Payment not found, payment ID: ${paymentId}`);

      return undefined;
    }

    logger.error('SCTM - getPaymentById - Failed to get payment', toErrorLog(error));

    throw new CustomError(error?.statusCode ?? 400, error?.message);
  }
};
