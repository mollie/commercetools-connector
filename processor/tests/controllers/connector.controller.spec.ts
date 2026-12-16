import { describe, jest, beforeEach, afterEach, it, expect } from '@jest/globals';
import { Request, Response } from 'express';
import { healthCheck, mollieStatus } from '../../src/controllers/connector.controller';
import { logger } from '../../src/utils/logger.utils';
import { Profile } from '@mollie/api-client';
import { getProfile } from '../../src/mollie/profile.mollie';
import CustomError from '../../src/errors/custom.error';

jest.mock('../../src/utils/logger.utils');
jest.mock('../../src/mollie/profile.mollie');

describe('Test connector.controller.ts', () => {
  let req: Partial<Request>;
  let res: Partial<Response>;

  beforeEach(() => {
    res = {
      // @ts-expect-error: ignore type error
      status: jest.fn().mockReturnThis(),
      // @ts-expect-error: ignore type error
      send: jest.fn(),
      // @ts-expect-error: ignore type error
      json: jest.fn(),
    };
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should return status code 200 with a successful health check response', async () => {
    req = {};
    await healthCheck(req as Request, res as Response);
    expect(logger.debug).toBeCalledTimes(1);
    expect(logger.debug).toHaveBeenCalledWith('SCTM - healthCheck - The connector is running healthily.');
    expect(res.status).toBeCalledWith(200);
  });

  describe('mollieStatus', () => {
    let statusRes: Partial<Response>;

    beforeEach(() => {
      statusRes = {
        // @ts-expect-error: ignore type error
        status: jest.fn().mockReturnThis(),
        // @ts-expect-error: ignore type error
        json: jest.fn().mockReturnThis(),
        // @ts-expect-error: ignore type error
        send: jest.fn().mockReturnThis(),
      };
    });

    it('should return 502 with a fixed body when getProfile rejects', async () => {
      const error = new CustomError(400, 'SCTM - getProfile - Failed to get Mollie profile with unknown errors');
      jest.mocked(getProfile).mockRejectedValueOnce(error);

      await mollieStatus({} as Request, statusRes as Response);

      expect(statusRes.status).toHaveBeenCalledTimes(1);
      expect(statusRes.status).toHaveBeenCalledWith(502);
      expect(statusRes.json).toHaveBeenCalledTimes(1);
      expect(statusRes.json).toHaveBeenCalledWith({ error: 'Mollie API request failed' });
      expect(statusRes.send).not.toHaveBeenCalled();
      expect(logger.error).toHaveBeenCalledWith(
        'SCTM - mollieStatus - Unexpected error occurred when processing request',
        expect.anything(),
      );
    });

    it('should return 200 with mode, name, website and status of the Mollie profile', async () => {
      jest.mocked(getProfile).mockResolvedValueOnce({
        id: 'pfl_test',
        email: 'merchant@example.com',
        mode: 'test',
        name: 'Test profile',
        website: 'https://example.com',
        status: 'verified',
      } as unknown as Profile);

      await mollieStatus({} as Request, statusRes as Response);

      expect(statusRes.status).toHaveBeenCalledWith(200);
      expect(statusRes.json).toHaveBeenCalledTimes(1);
      expect(statusRes.json).toHaveBeenCalledWith({
        mode: 'test',
        name: 'Test profile',
        website: 'https://example.com',
        status: 'verified',
      });
    });
  });
});
