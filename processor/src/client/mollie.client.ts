import { Client } from 'mollie-api-typescript';
import { getApiKey, readConfiguration } from '../utils/config.utils';
import { MOLLIE_REQUEST_TIMEOUT_MS, MOLLIE_USER_AGENT } from '../utils/constant.utils';

export type MollieClient = Client;

// No SDK retries: one attempt has to fit into the API extension timeout
const createMollieClient = (apiKey: string): MollieClient => {
  return new Client({
    security: { apiKey },
    customUserAgent: MOLLIE_USER_AGENT,
    timeoutMs: MOLLIE_REQUEST_TIMEOUT_MS,
    retryConfig: { strategy: 'none' },
  });
};

/**
 * Initializes the Mollie client using the API key from the configuration.
 *
 * @return {MollieClient} Returns the initialized Mollie client.
 */
export const initMollieClient = (): MollieClient => {
  return createMollieClient(getApiKey());
};

export const initMollieClientForApplePaySession = (): MollieClient => {
  return createMollieClient(readConfiguration().mollie.liveApiKey);
};
