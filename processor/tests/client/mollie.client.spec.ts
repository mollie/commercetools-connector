import { getApiKey, readConfiguration } from '../../src/utils/config.utils';
import { initMollieClient, initMollieClientForApplePaySession } from '../../src/client/mollie.client';
import { Client } from 'mollie-api-typescript';
import { describe, jest, expect, it } from '@jest/globals';
import { MOLLIE_REQUEST_TIMEOUT_MS, MOLLIE_USER_AGENT } from '../../src/utils/constant.utils';

jest.mock('mollie-api-typescript', () => ({
  Client: jest.fn(),
}));

jest.mock('../../src/utils/config.utils', () => ({
  getApiKey: jest.fn(),
  readConfiguration: jest.fn(),
}));

const expectedClientOptions = (apiKey: string) => ({
  security: { apiKey },
  customUserAgent: MOLLIE_USER_AGENT,
  timeoutMs: MOLLIE_REQUEST_TIMEOUT_MS,
  retryConfig: { strategy: 'none' },
});

describe('Test mollie.client.ts', () => {
  const mockClient = Client as unknown as jest.Mock;
  const mockGetApiKey = getApiKey as jest.Mock;
  const mockReadConfiguration = readConfiguration as jest.Mock;

  it('should initialize and return a Mollie client with the correct API key', () => {
    mockGetApiKey.mockReturnValue('test-api-key');

    const client = initMollieClient();

    expect(mockGetApiKey).toHaveBeenCalled();
    expect(mockClient).toHaveBeenCalledWith(expectedClientOptions('test-api-key'));
    expect(client).toBe(mockClient.mock.instances[0]);
  });

  it('should initialize and return a Mollie client for the Apple Pay session with the live API key', () => {
    mockReadConfiguration.mockReturnValue({
      mollie: {
        liveApiKey: 'live-api-key',
      },
    });

    const client = initMollieClientForApplePaySession();

    expect(mockReadConfiguration).toHaveBeenCalled();
    expect(mockClient).toHaveBeenCalledWith(expectedClientOptions('live-api-key'));
    expect(client).toBe(mockClient.mock.instances[0]);
  });
});
