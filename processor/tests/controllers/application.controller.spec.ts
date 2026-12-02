import { describe, jest, it, expect, beforeEach } from '@jest/globals';
import { Request, Response } from 'express';
import fetch from 'node-fetch';
import { getMethods } from '../../src/controllers/application.controller';

jest.mock('node-fetch', () => jest.fn());

describe('Test application.controller.ts', () => {
  let res: Partial<Response>;

  beforeEach(() => {
    res = {
      // @ts-expect-error: ignore type error
      status: jest.fn().mockReturnThis(),
      // @ts-expect-error: ignore type error
      json: jest.fn(),
    };
  });

  it('should respond with 400 when Mollie rejects the methods request', async () => {
    const detail = 'Missing authentication, or failed to authenticate';

    (fetch as unknown as jest.Mock).mockImplementation(async () =>
      Promise.resolve({
        json: () => Promise.resolve({ status: 401, title: 'Unauthorized Request', detail }),
        ok: false,
        status: 401,
      }),
    );

    await getMethods({} as Request, res as Response);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      errors: [expect.objectContaining({ message: `SCTM - getAllPaymentMethods - error: ${detail}` })],
    });
  });
});
