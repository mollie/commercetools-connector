import { createApiRoot } from '../client/create.client';
import { Extension } from '@commercetools/platform-sdk';
import { readConfiguration } from '../utils/config.utils';
import { buildExtensionAuthorizationHeader } from '../utils/extensionAuth.utils';

export const PAYMENT_EXTENSION_KEY = 'sctm-payment-create-update-extension';

export const PAYMENT_EXTENSION_TIMEOUT_MS = 10000;

export async function createPaymentExtension(applicationUrl: string): Promise<void> {
  const apiRoot = createApiRoot();
  const { clientId, clientSecret } = readConfiguration().commerceTools;

  const extension = await getPaymentExtension();

  if (extension) {
    await deletePaymentExtension(extension);
  }

  await apiRoot
    .extensions()
    .post({
      body: {
        key: PAYMENT_EXTENSION_KEY,
        destination: {
          type: 'HTTP',
          url: applicationUrl,
          authentication: {
            type: 'AuthorizationHeader',
            headerValue: buildExtensionAuthorizationHeader(clientId, clientSecret),
          },
        },
        triggers: [
          {
            resourceTypeId: 'payment',
            actions: ['Create', 'Update'],
          },
        ],
        timeoutInMs: PAYMENT_EXTENSION_TIMEOUT_MS,
      },
    })
    .execute();
}

export async function getPaymentExtension(): Promise<Extension | null> {
  const apiRoot = createApiRoot();

  const {
    body: { results: extensions },
  } = await apiRoot
    .extensions()
    .get({
      queryArgs: {
        where: `key = "${PAYMENT_EXTENSION_KEY}"`,
      },
    })
    .execute();

  return extensions[0] || null;
}

export async function getPaymentExtensionUrl(): Promise<string> {
  const destination = (await getPaymentExtension())?.destination;

  if (destination?.type !== 'HTTP') {
    throw new Error('Payment extension destination URL not found');
  }

  return destination.url;
}

export async function deletePaymentExtension(extension?: Extension | null): Promise<void> {
  const apiRoot = createApiRoot();

  if (!extension) {
    extension = await getPaymentExtension();
  }

  if (extension) {
    await apiRoot
      .extensions()
      .withKey({ key: PAYMENT_EXTENSION_KEY })
      .delete({
        queryArgs: {
          version: extension.version,
        },
      })
      .execute();
  }
}
