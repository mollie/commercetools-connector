import { initMollieClient } from '../client/mollie.client';
import { ErrorResponse as MollieApiError } from 'mollie-api-typescript/models/errors';
import {
  MollieRefund,
  MollieRefundListItem,
  PaymentRefundCancelParams,
  PaymentRefundCreateParams,
  PaymentRefundGetParams,
} from '../types/mollie.types';
import { logger } from '../utils/logger.utils';
import { toErrorLog } from '../utils/error.utils';
import CustomError from '../errors/custom.error';

const REFUND_LIST_LIMIT = 250;

export const createPaymentRefund = async ({
  paymentId,
  ...refundRequest
}: PaymentRefundCreateParams): Promise<MollieRefund> => {
  try {
    return await initMollieClient().refunds.create({ paymentId, refundRequest });
  } catch (error: unknown) {
    let errorMessage;

    if (error instanceof MollieApiError) {
      errorMessage = `SCTM - createPaymentRefund - Calling Mollie API - error: ${error.detail}`;
    } else {
      errorMessage = `SCTM - createPaymentRefund - Calling Mollie API - Failed to create refund with unknown errors`;
    }

    logger.error(errorMessage, {
      molliePaymentId: paymentId,
      error: toErrorLog(error),
    });

    throw new CustomError(400, errorMessage);
  }
};

/**
 * Retrieves a payment refund from the Mollie API.
 *
 * @param {string} refundId - The ID of the refund.
 * @param {PaymentRefundGetParams} params - The parameters for the refund.
 * @return {Promise<PaymentRefund>} A promise that resolves to the payment refund.
 * @throws {CustomError} If there is an error retrieving the refund.
 */
export const getPaymentRefund = async (refundId: string, params: PaymentRefundGetParams): Promise<MollieRefund> => {
  try {
    return await initMollieClient().refunds.get({ paymentId: params.paymentId, refundId });
  } catch (error: unknown) {
    let errorMessage;

    if (error instanceof MollieApiError) {
      errorMessage = `SCTM - getPaymentRefund - Calling Mollie API - error: ${error.detail}`;
    } else {
      errorMessage = `SCTM - getPaymentRefund - Calling Mollie API - Failed to cancel the refund with unknown errors`;
    }

    logger.error(errorMessage, {
      molliePaymentId: params.paymentId,
      mollieRefundId: refundId,
      error: toErrorLog(error),
    });

    throw new CustomError(400, errorMessage);
  }
};

/**
 * Cancels a payment refund by its ID using the provided parameters.
 *
 * @param {string} refundId - The ID of the payment refund to cancel.
 * @param {PaymentRefundCancelParams} params - The parameters for cancelling the payment refund.
 * @return {Promise<void>} A promise that resolves when the payment refund is cancelled, or rejects with an error.
 * @throws {CustomError} If there is an error cancelling the payment refund.
 */
export const cancelPaymentRefund = async (refundId: string, params: PaymentRefundCancelParams): Promise<void> => {
  try {
    await initMollieClient().refunds.cancel({ paymentId: params.paymentId, refundId });
  } catch (error: unknown) {
    let errorMessage;

    if (error instanceof MollieApiError) {
      errorMessage = `SCTM - cancelPaymentRefund - Calling Mollie API - error: ${error.detail}`;
    } else {
      errorMessage = `SCTM - cancelPaymentRefund - Calling Mollie API - Failed to cancel the refund with unknown errors`;
    }

    logger.error(errorMessage, {
      mollieRefundId: refundId,
      molliePaymentId: params.paymentId,
      error: toErrorLog(error),
    });

    throw new CustomError(400, errorMessage);
  }
};

/**
 * Lists the refunds of a Mollie payment. The payment response of mollie-api-typescript has no embedded refunds.
 *
 * @param {string} paymentId - The ID of the Mollie payment.
 * @return {Promise<MollieRefundListItem[]>} A promise that resolves to the refunds of the payment.
 */
export const listPaymentRefunds = async (paymentId: string): Promise<MollieRefundListItem[]> => {
  const response = await initMollieClient().refunds.list({ paymentId, limit: REFUND_LIST_LIMIT });

  return response.result.embedded.refunds;
};
