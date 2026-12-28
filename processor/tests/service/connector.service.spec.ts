import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Extension } from '@commercetools/platform-sdk';
import { removeExtension } from '../../src/service/connector.service';
import { deletePaymentExtension, getPaymentExtension } from '../../src/commercetools/extensions.commercetools';
import { logger } from '../../src/utils/logger.utils';

jest.mock('../../src/commercetools/extensions.commercetools', () => ({
  createPaymentExtension: jest.fn(),
  deletePaymentExtension: jest.fn(),
  getPaymentExtension: jest.fn(),
}));

jest.mock('../../src/commercetools/customFields.commercetools', () => ({
  createCustomPaymentType: jest.fn(),
  createCustomPaymentInterfaceInteractionType: jest.fn(),
  createCustomTransactionType: jest.fn(),
}));

const OWN_URL = 'https://service-own.europe-west1.gcp.commercetools.app/processor';
const OTHER_URL = 'https://service-other.europe-west1.gcp.commercetools.app/processor';

const extension = (url: string) =>
  ({
    key: 'sctm-payment-create-update-extension',
    version: 1,
    destination: { type: 'HTTP', url },
  }) as unknown as Extension;

describe('Test removeExtension', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should delete the extension of this deployment', async () => {
    const ownExtension = extension(OWN_URL);
    (getPaymentExtension as jest.Mock).mockReturnValueOnce(ownExtension);

    await removeExtension('https://service-own.europe-west1.gcp.commercetools.app');

    expect(deletePaymentExtension).toHaveBeenCalledWith(ownExtension);
  });

  it('should keep the extension of another deployment', async () => {
    (getPaymentExtension as jest.Mock).mockReturnValueOnce(extension(OTHER_URL));

    await removeExtension(OWN_URL);

    expect(deletePaymentExtension).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      'SCTM - removeExtension - The payment extension belongs to another deployment, keeping it',
    );
  });

  it('should delete the extension when the deployment URL is not set', async () => {
    const otherExtension = extension(OTHER_URL);
    (getPaymentExtension as jest.Mock).mockReturnValueOnce(otherExtension);

    await removeExtension(undefined);

    expect(deletePaymentExtension).toHaveBeenCalledWith(otherExtension);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('should do nothing when there is no extension', async () => {
    (getPaymentExtension as jest.Mock).mockReturnValueOnce(null);

    await removeExtension(OWN_URL);

    expect(deletePaymentExtension).not.toHaveBeenCalled();
  });
});
