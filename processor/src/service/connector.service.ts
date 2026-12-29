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
import { migrateWebhookUrls } from './webhookMigration.service';
import { createWebhookUrl } from '../utils/map.utils';
import { logger } from '../utils/logger.utils';
import { toErrorLog } from '../utils/error.utils';

export const createExtensionAndCustomFields = async (extensionUrl: string): Promise<void> => {
  await createPaymentExtension(extensionUrl);
  await createCustomPaymentType();
  await createCustomPaymentInterfaceInteractionType();
  await createCustomTransactionType();
};

/**
 * Moves the webhook URL of open Mollie payments to this deployment. Runs after a deployment, so payments
 * created by an earlier installation keep receiving status updates. Never throws: a failed migration must
 * not fail the deployment.
 *
 * @param {string} extensionUrl - The URL of this deployment's payment API extension.
 */
export const migrateWebhookUrlsToDeployment = async (extensionUrl: string): Promise<void> => {
  try {
    await migrateWebhookUrls(createWebhookUrl(extensionUrl));
  } catch (error: unknown) {
    logger.error('SCTM - migrateWebhookUrlsToDeployment - Webhook URL migration failed', toErrorLog(error));
  }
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
