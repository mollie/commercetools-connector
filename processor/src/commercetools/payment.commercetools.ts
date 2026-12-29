import { Payment, PaymentUpdateAction } from '@commercetools/platform-sdk';
import { logger } from '../utils/logger.utils';
import { toErrorLog } from '../utils/error.utils';
import CustomError from '../errors/custom.error';
import { createApiRoot } from '../client/create.client';

export const getPaymentByMolliePaymentId = async (molliePaymentId: string): Promise<Payment> => {
  const payments = await createApiRoot()
    .payments()
    .get({
      queryArgs: {
        where: `transactions(interactionId="${molliePaymentId}")`,
      },
    })
    .execute();

  const results = payments.body.results;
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

/**
 * Reads one page of payments created after the given time that still have a transaction in state Initial or
 * Pending, sorted by ID.
 *
 * @param {string} createdAfter - ISO timestamp; only payments created after it.
 * @param {number} limit - The page size.
 * @param {string} [afterId] - Only payments with an ID greater than this one, for cursor pagination.
 * @return {Promise<Payment[]>} The payments of the page.
 */
export async function getPaymentsWithOpenTransactions(
  createdAfter: string,
  limit: number,
  afterId?: string,
): Promise<Payment[]> {
  const conditions = [`createdAt > "${createdAfter}"`, 'transactions(state="Initial" or state="Pending")'];
  if (afterId) {
    conditions.push(`id > "${afterId}"`);
  }

  const response = await createApiRoot()
    .payments()
    .get({
      queryArgs: {
        where: conditions.join(' and '),
        sort: 'id asc',
        limit,
        withTotal: false,
      },
    })
    .execute();

  return response.body.results;
}
