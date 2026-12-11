import { createHmac } from 'crypto';

const EXTENSION_CALLBACK_PURPOSE = 'sctm-extension-callback';

export const createExtensionCallbackSecret = (clientSecret: string): string =>
  createHmac('sha256', clientSecret).update(EXTENSION_CALLBACK_PURPOSE).digest('hex');

export const buildExtensionAuthorizationHeader = (clientId: string, clientSecret: string): string => {
  const credentials = `${clientId}:${createExtensionCallbackSecret(clientSecret)}`;

  return `Basic ${Buffer.from(credentials).toString('base64')}`;
};
