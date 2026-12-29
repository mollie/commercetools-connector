import { MolliePayment } from '../types/mollie.types';
import { getPaymentExtensionUrl } from '../commercetools/extensions.commercetools';
import { getPaymentById, updatePaymentWebhookUrl } from '../mollie/payment.mollie';
import { createWebhookUrl } from '../utils/map.utils';
import { logger } from '../utils/logger.utils';
import { toErrorLog } from '../utils/error.utils';

/**
 * Points the webhook URL of a Mollie payment to the current deployment.
 *
 * A payment keeps the webhook URL it was created with. After a new installation of the connector, that URL points
 * to a deployment that no longer exists. Call this before an action whose result Mollie reports through the
 * payment's webhook (refund, capture, cancel). It never throws: a failed update must not fail the action itself.
 *
 * @param {MolliePayment | string} payment - The Mollie payment as read from Mollie, or its ID to read it.
 * @return {Promise<boolean>} True if the webhook URL was updated.
 */
export const ensureCurrentWebhookUrl = async (payment: MolliePayment | string): Promise<boolean> => {
  const molliePaymentId = typeof payment === 'string' ? payment : payment.id;

  try {
    const molliePayment = typeof payment === 'string' ? await getPaymentById(payment) : payment;
    const webhookUrl = createWebhookUrl(await getPaymentExtensionUrl());

    if (molliePayment.webhookUrl === webhookUrl) {
      return false;
    }

    await updatePaymentWebhookUrl(molliePayment.id, webhookUrl);
    logger.info(`SCTM - ensureCurrentWebhookUrl - Updated webhook URL, Mollie Payment ID: ${molliePayment.id}`);

    return true;
  } catch (error: unknown) {
    logger.warn(
      `SCTM - ensureCurrentWebhookUrl - Failed to update webhook URL, Mollie Payment ID: ${molliePaymentId}`,
      toErrorLog(error),
    );

    return false;
  }
};
