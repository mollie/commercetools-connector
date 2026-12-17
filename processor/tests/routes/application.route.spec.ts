import { NextFunction, Request, Response } from 'express';
import { describe, expect, it, jest } from '@jest/globals';
import serviceRouter from '../../src/routes/application.route';
import { failedAuthRateLimiter } from '../../src/middleware/rateLimit.middleware';
import { getAllPaymentMethods } from '../../src/mollie/payment.mollie';
import { getPaymentExtensionUrl } from '../../src/commercetools/extensions.commercetools';

jest.mock('../../src/mollie/payment.mollie');
jest.mock('../../src/commercetools/extensions.commercetools');
jest.mock('../../src/middleware/rateLimit.middleware', () => ({
  failedAuthRateLimiter: jest.fn((req: Request, res: Response, next: NextFunction) => next()),
}));

// Valid extension, so the rejection below comes from the missing token, not from a missing extension.
(getPaymentExtensionUrl as jest.Mock).mockResolvedValue(
  'https://service-xyz.europe-west1.gcp.commercetools.app/processor' as never,
);

const layers = (serviceRouter as any).stack;

describe('application router', () => {
  it('registers the session check before the /methods route', () => {
    const methodsIndex = layers.findIndex((layer: any) => layer.route?.path === '/methods');

    expect(methodsIndex).toBeGreaterThan(0);
    expect(layers[0].route).toBeUndefined();
  });

  it('registers the rate limiter before the session check', () => {
    expect(layers[0].handle).toBe(failedAuthRateLimiter);
  });

  it('rejects a request without a token and loads no data', async () => {
    const req = {
      headers: {},
      originalUrl: '/application/methods',
      url: '/methods',
      method: 'GET',
    } as unknown as Request;
    const res = { status: jest.fn().mockReturnThis() } as unknown as Response;
    let next!: NextFunction;

    // Dispatch through the whole router: resolves on rejection (next) or if getMethods answers (res.json).
    await new Promise<void>((resolve) => {
      next = jest.fn(() => resolve()) as unknown as NextFunction;
      res.json = jest.fn(() => {
        resolve();
        return res;
      }) as unknown as Response['json'];
      serviceRouter(req, res, next);
    });

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
    expect(res.json).not.toHaveBeenCalled();
    expect(getAllPaymentMethods).not.toHaveBeenCalled();
  });
});
