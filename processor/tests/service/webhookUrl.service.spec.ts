import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { MolliePayment } from '../../src/types/mollie.types';
import { ensureCurrentWebhookUrl } from '../../src/service/webhookUrl.service';
import { getPaymentById, updatePaymentWebhookUrl } from '../../src/mollie/payment.mollie';
import { getPaymentExtensionUrl } from '../../src/commercetools/extensions.commercetools';
import { logger } from '../../src/utils/logger.utils';

jest.mock('../../src/mollie/payment.mollie', () => ({
  getPaymentById: jest.fn(),
  updatePaymentWebhookUrl: jest.fn(),
}));

jest.mock('../../src/commercetools/extensions.commercetools', () => ({
  getPaymentExtensionUrl: jest.fn(),
}));

const CURRENT_EXTENSION_URL = 'https://service-new.europe-west1.gcp.commercetools.app/processor';
const CURRENT_WEBHOOK_URL = 'https://service-new.europe-west1.gcp.commercetools.app/webhook';
const OLD_WEBHOOK_URL = 'https://service-old.europe-west1.gcp.commercetools.app/webhook';

const molliePayment = (webhookUrl?: string) => ({ id: 'tr_test', webhookUrl }) as unknown as MolliePayment;

describe('Test ensureCurrentWebhookUrl', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should not update a payment that already points to this deployment', async () => {
    (getPaymentExtensionUrl as jest.Mock).mockReturnValueOnce(CURRENT_EXTENSION_URL);

    const result = await ensureCurrentWebhookUrl(molliePayment(CURRENT_WEBHOOK_URL));

    expect(result).toBe(false);
    expect(updatePaymentWebhookUrl).not.toHaveBeenCalled();
    expect(getPaymentById).not.toHaveBeenCalled();
  });

  it('should update a payment that points to another deployment', async () => {
    (getPaymentExtensionUrl as jest.Mock).mockReturnValueOnce(CURRENT_EXTENSION_URL);

    const result = await ensureCurrentWebhookUrl(molliePayment(OLD_WEBHOOK_URL));

    expect(result).toBe(true);
    expect(updatePaymentWebhookUrl).toHaveBeenCalledWith('tr_test', CURRENT_WEBHOOK_URL);
  });

  it('should read the payment from Mollie when called with an ID', async () => {
    (getPaymentExtensionUrl as jest.Mock).mockReturnValueOnce(CURRENT_EXTENSION_URL);
    (getPaymentById as jest.Mock).mockReturnValueOnce(molliePayment(OLD_WEBHOOK_URL));

    const result = await ensureCurrentWebhookUrl('tr_test');

    expect(getPaymentById).toHaveBeenCalledWith('tr_test');
    expect(updatePaymentWebhookUrl).toHaveBeenCalledWith('tr_test', CURRENT_WEBHOOK_URL);
    expect(result).toBe(true);
  });

  it('should log and not throw when the update fails', async () => {
    (getPaymentExtensionUrl as jest.Mock).mockReturnValueOnce(CURRENT_EXTENSION_URL);
    (updatePaymentWebhookUrl as jest.Mock).mockImplementationOnce(() => {
      throw new Error('Mollie error');
    });

    const result = await ensureCurrentWebhookUrl(molliePayment(OLD_WEBHOOK_URL));

    expect(result).toBe(false);
    expect(logger.warn).toHaveBeenCalledWith(
      'SCTM - ensureCurrentWebhookUrl - Failed to update webhook URL, Mollie Payment ID: tr_test',
      expect.anything(),
    );
  });

  it('should log and not throw when the payment cannot be read', async () => {
    (getPaymentById as jest.Mock).mockImplementationOnce(() => {
      throw new Error('Not found');
    });

    const result = await ensureCurrentWebhookUrl('tr_test');

    expect(result).toBe(false);
    expect(updatePaymentWebhookUrl).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
