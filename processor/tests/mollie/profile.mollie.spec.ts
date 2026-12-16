import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { getProfile } from '../../src/mollie/profile.mollie';
import { ProfileResponse } from 'mollie-api-typescript/models';
import { ErrorResponse } from 'mollie-api-typescript/models/errors';
import { initMollieClient } from '../../src/client/mollie.client';

jest.mock('../../src/client/mollie.client', () => ({
  initMollieClient: jest.fn(),
}));

describe('Test profile.mollie.ts', () => {
  let mockProfile: ProfileResponse;

  beforeEach(() => {
    mockProfile = {
      mode: 'test',
      name: 'Test Profile',
      website: 'https://example.com',
      status: 'verified',
    } as unknown as ProfileResponse;

    (initMollieClient as jest.Mock).mockReturnValue({
      profiles: {
        getCurrent: jest.fn().mockReturnValue(mockProfile),
      },
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should return the current profile', async () => {
    const profile = await getProfile();
    expect(profile).toEqual(mockProfile);
    expect(initMollieClient).toHaveBeenCalled();
  });

  it('should throw a CustomError with the Mollie detail when Mollie returns an API error', async () => {
    const mollieError = Object.assign(Object.create(ErrorResponse.prototype), {
      detail: 'Missing authentication, or failed to authenticate',
    });
    (initMollieClient as jest.Mock).mockReturnValue({
      profiles: {
        // @ts-expect-error: mockRejectedValue type
        getCurrent: jest.fn().mockRejectedValue(mollieError),
      },
    });

    await expect(getProfile()).rejects.toThrow(
      'SCTM - getProfile - error: Missing authentication, or failed to authenticate, field: undefined',
    );
  });

  it('should throw a general error when an unknown exception is thrown', async () => {
    (initMollieClient as jest.Mock).mockReturnValue({
      profiles: {
        // @ts-expect-error: mockRejectedValue type
        getCurrent: jest.fn().mockRejectedValue(new Error('Network down')),
      },
    });

    await expect(getProfile()).rejects.toThrow('SCTM - getProfile - Failed to get Mollie profile with unknown errors');
  });
});
