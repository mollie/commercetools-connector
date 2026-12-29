import { PaymentResponseStatus } from 'mollie-api-typescript/models';
import { MolliePayment } from '../types/mollie.types';
import { Payment } from '@commercetools/platform-sdk';
import { getPaymentsWithOpenTransactions } from '../commercetools/payment.commercetools';
import { getPaymentById, updatePaymentWebhookUrl } from '../mollie/payment.mollie';
import { handlePaymentWebhook } from './payment.service';
import { CTTransactionState, CTTransactionType, molliePaymentToCTStatusMap } from '../types/commercetools.types';
import { logger } from '../utils/logger.utils';
import { toErrorLog } from '../utils/error.utils';

export const MIGRATION_PAGE_SIZE = 100;
export const MIGRATION_CONCURRENCY = 5;
// Open payments and authorizations expire well within this window (bank transfer due date at most 100 days,
// authorizations about 30 days). Older payments are final at Mollie and are not changed on deploy.
export const MIGRATION_MAX_AGE_DAYS = 100;

const MOLLIE_PAYMENT_ID_PREFIX = 'tr_';

export type WebhookMigrationResult = {
  scanned: number;
  updated: number;
  resynced: number;
  failed: number;
};

type PaymentOutcome = 'unchanged' | 'updated' | 'resynced' | 'failed';

const isMolliePayment = (ctPayment: Payment): boolean =>
  ctPayment.paymentMethodInfo?.paymentInterface?.toLowerCase() === 'mollie';

/**
 * The Mollie payment IDs of a commercetools payment. A payment holds more than one after retried attempts.
 */
export const getMolliePaymentIds = (ctPayment: Payment): string[] => {
  const ids = ctPayment.transactions
    .map((transaction) => transaction.interactionId)
    .filter((id): id is string => !!id && id.startsWith(MOLLIE_PAYMENT_ID_PREFIX));

  return [...new Set(ids)];
};

/**
 * Whether a missed webhook may have left the commercetools payment behind the Mollie payment.
 *
 * Open and pending payments have nothing to report yet. For a manual-capture payment that is not paid, the
 * webhook handler adds an Authorization transaction on every call (Success for authorized, Failure for expired,
 * failed or canceled). If that transaction already exists, the webhook did arrive, and a resync would only add a
 * duplicate. For all other cases the handler compares states and changes nothing that is already up to date.
 */
export const needsResync = (ctPayment: Payment, molliePayment: MolliePayment): boolean => {
  if (molliePayment.status === PaymentResponseStatus.Open || molliePayment.status === PaymentResponseStatus.Pending) {
    return false;
  }

  const reportedState = molliePaymentToCTStatusMap[molliePayment.status];

  return !ctPayment.transactions.some(
    (transaction) =>
      transaction.type === CTTransactionType.Authorization &&
      transaction.interactionId === molliePayment.id &&
      transaction.state === reportedState,
  );
};

/**
 * A resync updates the commercetools payment, and every update runs the payment API extension. An Initial
 * transaction is an open request (refund, cancel, new payment) that the extension would execute then, for
 * example a refund that failed months ago. The resync must not trigger it.
 */
export const hasInitialTransaction = (ctPayment: Payment): boolean =>
  ctPayment.transactions.some((transaction) => transaction.state === CTTransactionState.Initial);

const migrateMolliePayment = async (
  ctPayment: Payment,
  molliePaymentId: string,
  webhookUrl: string,
): Promise<PaymentOutcome> => {
  try {
    const molliePayment = await getPaymentById(molliePaymentId);

    if (molliePayment.webhookUrl === webhookUrl) {
      return 'unchanged';
    }

    await updatePaymentWebhookUrl(molliePaymentId, webhookUrl);

    if (!needsResync(ctPayment, molliePayment)) {
      return 'updated';
    }

    if (hasInitialTransaction(ctPayment)) {
      logger.warn(
        `SCTM - migrateWebhookUrls - Skipped status sync because of an Initial transaction, Mollie Payment ID: ${molliePaymentId}, CommerceTools Payment ID: ${ctPayment.id}`,
      );

      return 'updated';
    }

    await handlePaymentWebhook(molliePaymentId);

    return 'resynced';
  } catch (error: unknown) {
    logger.warn(
      `SCTM - migrateWebhookUrls - Failed to migrate Mollie Payment ID: ${molliePaymentId}, CommerceTools Payment ID: ${ctPayment.id}`,
      toErrorLog(error),
    );

    return 'failed';
  }
};

/**
 * The Mollie payments of one commercetools payment run one after another, because a resync updates the
 * commercetools payment and parallel updates would conflict on its version.
 */
const migrateCtPayment = async (
  ctPayment: Payment,
  webhookUrl: string,
  result: WebhookMigrationResult,
): Promise<void> => {
  for (const molliePaymentId of getMolliePaymentIds(ctPayment)) {
    result.scanned++;
    const outcome = await migrateMolliePayment(ctPayment, molliePaymentId, webhookUrl);

    if (outcome === 'updated') result.updated++;
    if (outcome === 'resynced') {
      result.updated++;
      result.resynced++;
    }
    if (outcome === 'failed') result.failed++;
  }
};

const runWithConcurrency = async <T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> => {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await worker(item);
    }
  });

  await Promise.all(runners);
};

/**
 * Points the webhook URL of every Mollie payment that can still change to the given URL, and pulls the
 * current Mollie status for those whose webhooks may have gone to a removed deployment.
 *
 * Covers commercetools payments created in the last MIGRATION_MAX_AGE_DAYS days with a transaction in state
 * Initial or Pending: open payments, authorized payments waiting for capture and pending refunds. Paid and older
 * payments are updated when the connector acts on them (see ensureCurrentWebhookUrl). A failure for one payment is logged and does not stop the others.
 *
 * @param {string} webhookUrl - The webhook URL of the current deployment.
 * @return {Promise<WebhookMigrationResult>} The counts of the run.
 */
export const migrateWebhookUrls = async (webhookUrl: string): Promise<WebhookMigrationResult> => {
  const result: WebhookMigrationResult = { scanned: 0, updated: 0, resynced: 0, failed: 0 };
  const createdAfter = new Date(Date.now() - MIGRATION_MAX_AGE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  let afterId: string | undefined;

  for (;;) {
    const page = await getPaymentsWithOpenTransactions(createdAfter, MIGRATION_PAGE_SIZE, afterId);

    await runWithConcurrency(page.filter(isMolliePayment), MIGRATION_CONCURRENCY, (ctPayment) =>
      migrateCtPayment(ctPayment, webhookUrl, result),
    );

    if (page.length < MIGRATION_PAGE_SIZE) {
      break;
    }
    afterId = page[page.length - 1].id;
  }

  logger.info(
    `SCTM - migrateWebhookUrls - scanned: ${result.scanned}, updated: ${result.updated}, resynced: ${result.resynced}, failed: ${result.failed}`,
  );

  return result;
};
