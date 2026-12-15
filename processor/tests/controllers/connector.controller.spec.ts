import { describe, jest, beforeEach, afterEach, it, expect } from '@jest/globals';
import { Request, Response } from 'express';
import { healthCheck } from '../../src/controllers/connector.controller';
import { logger } from '../../src/utils/logger.utils';

jest.mock('../../src/utils/logger.utils');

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
});
