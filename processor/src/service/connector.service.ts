import {
  createPaymentExtension,
  deletePaymentExtension,
  getPaymentExtension,
} from '../commercetools/extensions.commercetools';
import {
  createCustomPaymentType,
  createCustomPaymentInterfaceInteractionType,
  createCustomTransactionType,
} from '../commercetools/customFields.commercetools';
import { logger } from '../utils/logger.utils';

export const createExtensionAndCustomFields = async (extensionUrl: string): Promise<void> => {
  await createPaymentExtension(extensionUrl);
  await createCustomPaymentType();
  await createCustomPaymentInterfaceInteractionType();
  await createCustomTransactionType();
};

/**
 * Removes the payment API extension, unless it belongs to another deployment.
 *
 * Several deployments share the extension key. When a new installation replaced the extension, undeploying the
 * old one must not remove the new one. If this deployment's URL is unknown, the extension is removed as before.
 *
 * @param {string} [serviceUrl] - The URL of this deployment (CONNECT_SERVICE_URL).
 */
export const removeExtension = async (serviceUrl?: string): Promise<void> => {
  const extension = await getPaymentExtension();

  if (!extension) {
    return;
  }

  if (!serviceUrl) {
    logger.warn('SCTM - removeExtension - Deployment URL is not set, removing the payment extension without check');
  } else if (extension.destination.type === 'HTTP' && !isSameOrigin(extension.destination.url, serviceUrl)) {
    logger.info('SCTM - removeExtension - The payment extension belongs to another deployment, keeping it');

    return;
  }

  await deletePaymentExtension(extension);
};

const isSameOrigin = (url: string, otherUrl: string): boolean => {
  try {
    return new URL(url).origin === new URL(otherUrl).origin;
  } catch {
    return false;
  }
};
