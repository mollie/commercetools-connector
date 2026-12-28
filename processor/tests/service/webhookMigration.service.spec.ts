import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Payment } from '@commercetools/platform-sdk';
import { PaymentResponseStatus } from 'mollie-api-typescript/models';
import { MolliePayment } from '../../src/types/mollie.types';
import {
  getMolliePaymentIds,
  MIGRATION_PAGE_SIZE,
  migrateWebhookUrls,
  needsResync,
} from '../../src/service/webhookMigration.service';
import { getPaymentsWithOpenTransactions } from '../../src/commercetools/payment.commercetools';
import { getPaymentById, updatePaymentWebhookUrl } from '../../src/mollie/payment.mollie';
import { handlePaymentWebhook } from '../../src/service/payment.service';
import { logger } from '../../src/utils/logger.utils';

jest.mock('../../src/commercetools/payment.commercetools', () => ({
  getPaymentsWithOpenTransactions: jest.fn(),
}));

jest.mock('../../src/mollie/payment.mollie', () => ({
  getPaymentById: jest.fn(),
  updatePaymentWebhookUrl: jest.fn(),
}));

jest.mock('../../src/service/payment.service', () => ({
  handlePaymentWebhook: jest.fn(),
}));

const NEW_WEBHOOK_URL = 'https://service-new.europe-west1.gcp.commercetools.app/webhook';
const OLD_WEBHOOK_URL = 'https://service-old.europe-west1.gcp.commercetools.app/webhook';

const ctPayment = (
  id: string,
  transactions: { type: string; interactionId?: string; state?: string }[],
  paymentInterface = 'mollie',
): Payment =>
  ({
    id,
    paymentMethodInfo: { paymentInterface },
    transactions: transactions.map((transaction, index) => ({
      id: `${id}-t${index}`,
      state: 'Pending',
      ...transaction,
    })),
  }) as unknown as Payment;

const molliePayment = (id: string, status: PaymentResponseStatus, webhookUrl = OLD_WEBHOOK_URL): MolliePayment =>
  ({ id, status, webhookUrl }) as unknown as MolliePayment;

const mockMolliePayments = (payments: MolliePayment[]) => {
  (getPaymentById as jest.Mock).mockImplementation((id: unknown) => {
    const payment = payments.find((p) => p.id === id);
    if (!payment) {
      throw new Error('Not found');
    }
    return payment;
  });
};

describe('Test getMolliePaymentIds', () => {
  it('should return the unique Mollie payment IDs and ignore refund IDs', () => {
    const payment = ctPayment('p1', [
      { type: 'Charge', interactionId: 'tr_1' },
      { type: 'Authorization', interactionId: 'tr_1' },
      { type: 'Charge', interactionId: 'tr_2' },
      { type: 'Refund', interactionId: 're_1' },
      { type: 'Charge' },
    ]);

    expect(getMolliePaymentIds(payment)).toEqual(['tr_1', 'tr_2']);
  });
});

describe('Test needsResync', () => {
  const payment = ctPayment('p1', [{ type: 'Charge', interactionId: 'tr_1' }]);

  it.each([PaymentResponseStatus.Open, PaymentResponseStatus.Pending])('should not resync a %s payment', (status) => {
    expect(needsResync(payment, molliePayment('tr_1', status))).toBe(false);
  });

  it.each([
    PaymentResponseStatus.Paid,
    PaymentResponseStatus.Failed,
    PaymentResponseStatus.Expired,
    PaymentResponseStatus.Canceled,
  ])('should resync a %s payment', (status) => {
    expect(needsResync(payment, molliePayment('tr_1', status))).toBe(true);
  });

  it('should resync an authorized payment without Authorization transaction', () => {
    expect(needsResync(payment, molliePayment('tr_1', PaymentResponseStatus.Authorized))).toBe(true);
  });

  it('should not resync an authorized payment that already has its Authorization transaction', () => {
    const authorized = ctPayment('p1', [
      { type: 'Charge', interactionId: 'tr_1' },
      { type: 'Authorization', interactionId: 'tr_1', state: 'Success' },
    ]);

    expect(needsResync(authorized, molliePayment('tr_1', PaymentResponseStatus.Authorized))).toBe(false);
  });
});

describe('Test migrateWebhookUrls', () => {
  afterEach(() => {
    jest.clearAllMocks();
    jest.resetAllMocks();
  });

  it('should update stale payments, resync those with a missed status and skip current ones', async () => {
    (getPaymentsWithOpenTransactions as jest.Mock).mockReturnValueOnce([
      ctPayment('p1', [{ type: 'Charge', interactionId: 'tr_open' }]),
      ctPayment('p2', [{ type: 'Charge', interactionId: 'tr_paid' }]),
      ctPayment('p3', [{ type: 'Charge', interactionId: 'tr_current' }]),
    ]);
    mockMolliePayments([
      molliePayment('tr_open', PaymentResponseStatus.Open),
      molliePayment('tr_paid', PaymentResponseStatus.Paid),
      molliePayment('tr_current', PaymentResponseStatus.Open, NEW_WEBHOOK_URL),
    ]);

    const result = await migrateWebhookUrls(NEW_WEBHOOK_URL);

    expect(updatePaymentWebhookUrl).toHaveBeenCalledTimes(2);
    expect(updatePaymentWebhookUrl).toHaveBeenCalledWith('tr_open', NEW_WEBHOOK_URL);
    expect(updatePaymentWebhookUrl).toHaveBeenCalledWith('tr_paid', NEW_WEBHOOK_URL);
    expect(handlePaymentWebhook).toHaveBeenCalledTimes(1);
    expect(handlePaymentWebhook).toHaveBeenCalledWith('tr_paid');
    expect(result).toEqual({ scanned: 3, updated: 2, resynced: 1, failed: 0 });
    expect(logger.info).toHaveBeenCalledWith(
      'SCTM - migrateWebhookUrls - scanned: 3, updated: 2, resynced: 1, failed: 0',
    );
  });

  it('should skip payments of other payment interfaces', async () => {
    (getPaymentsWithOpenTransactions as jest.Mock).mockReturnValueOnce([
      ctPayment('p1', [{ type: 'Charge', interactionId: 'tr_other' }], 'stripe'),
    ]);

    const result = await migrateWebhookUrls(NEW_WEBHOOK_URL);

    expect(getPaymentById).not.toHaveBeenCalled();
    expect(result).toEqual({ scanned: 0, updated: 0, resynced: 0, failed: 0 });
  });

  it('should continue after a failed payment', async () => {
    (getPaymentsWithOpenTransactions as jest.Mock).mockReturnValueOnce([
      ctPayment('p1', [{ type: 'Charge', interactionId: 'tr_missing' }]),
      ctPayment('p2', [{ type: 'Charge', interactionId: 'tr_open' }]),
    ]);
    mockMolliePayments([molliePayment('tr_open', PaymentResponseStatus.Open)]);

    const result = await migrateWebhookUrls(NEW_WEBHOOK_URL);

    expect(updatePaymentWebhookUrl).toHaveBeenCalledWith('tr_open', NEW_WEBHOOK_URL);
    expect(result).toEqual({ scanned: 2, updated: 1, resynced: 0, failed: 1 });
    expect(logger.warn).toHaveBeenCalledWith(
      'SCTM - migrateWebhookUrls - Failed to migrate Mollie Payment ID: tr_missing, CommerceTools Payment ID: p1',
      expect.anything(),
    );
  });

  it('should count a failed resync as failed', async () => {
    (getPaymentsWithOpenTransactions as jest.Mock).mockReturnValueOnce([
      ctPayment('p1', [{ type: 'Charge', interactionId: 'tr_paid' }]),
    ]);
    mockMolliePayments([molliePayment('tr_paid', PaymentResponseStatus.Paid)]);
    (handlePaymentWebhook as jest.Mock).mockImplementationOnce(() => {
      throw new Error('Version conflict');
    });

    const result = await migrateWebhookUrls(NEW_WEBHOOK_URL);

    expect(updatePaymentWebhookUrl).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ scanned: 1, updated: 0, resynced: 0, failed: 1 });
  });

  it('should page through all payments by id', async () => {
    const fullPage = Array.from({ length: MIGRATION_PAGE_SIZE }, (_, index) =>
      ctPayment(`p${String(index).padStart(3, '0')}`, [{ type: 'Charge', interactionId: `tr_${index}` }]),
    );
    (getPaymentsWithOpenTransactions as jest.Mock)
      .mockReturnValueOnce(fullPage)
      .mockReturnValueOnce([ctPayment('p999', [{ type: 'Charge', interactionId: 'tr_last' }])]);
    mockMolliePayments([]);

    const result = await migrateWebhookUrls(NEW_WEBHOOK_URL);

    expect(getPaymentsWithOpenTransactions).toHaveBeenCalledTimes(2);
    expect(getPaymentsWithOpenTransactions).toHaveBeenNthCalledWith(1, MIGRATION_PAGE_SIZE, undefined);
    expect(getPaymentsWithOpenTransactions).toHaveBeenNthCalledWith(2, MIGRATION_PAGE_SIZE, 'p099');
    expect(result.scanned).toBe(MIGRATION_PAGE_SIZE + 1);
  });

  it('should migrate all Mollie payments of one commercetools payment one after another', async () => {
    const calls: string[] = [];
    (getPaymentsWithOpenTransactions as jest.Mock).mockReturnValueOnce([
      ctPayment('p1', [
        { type: 'Charge', interactionId: 'tr_a', state: 'Failure' },
        { type: 'Charge', interactionId: 'tr_b' },
      ]),
    ]);
    mockMolliePayments([
      molliePayment('tr_a', PaymentResponseStatus.Failed),
      molliePayment('tr_b', PaymentResponseStatus.Paid),
    ]);
    (handlePaymentWebhook as jest.Mock).mockImplementation(async (id: unknown) => {
      calls.push(`start ${id}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      calls.push(`end ${id}`);
      return true;
    });

    await migrateWebhookUrls(NEW_WEBHOOK_URL);

    expect(calls).toEqual(['start tr_a', 'end tr_a', 'start tr_b', 'end tr_b']);
  });
});
