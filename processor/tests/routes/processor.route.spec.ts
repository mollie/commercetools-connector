import { describe, it, jest, beforeEach, expect, afterEach } from '@jest/globals';
import { Request, Response, NextFunction } from 'express';
import webhookRouter from '../../src/routes/processor.route';

describe('Test src/route/processor.route.ts', () => {
  let req: Partial<Request>;
  let res: Partial<Response>;
  const next: NextFunction = jest.fn();

  beforeEach(() => {
    req = {
      body: jest.fn().mockReturnValue({ id: 'tr_123' }),
    };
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

  describe('GET /processor/health-check', () => {
    it('should return 200 and "SCTM - healthCheck - The connector is running healthily."', async () => {
      const layer = webhookRouter.stack.find(
        //@ts-expect-error route should be always available
        (layer) => layer.route.path === '/health-check' && layer.route.methods.get,
      );

      expect(layer).toBeDefined();

      //@ts-expect-error handler should be always available
      const handler = layer.route.stack[0].handle;

      expect(handler).toBeDefined();

      await handler(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(200);
    });
  });

  describe('POST /processor/', () => {
    it('should return 200', async () => {
      const layer = webhookRouter.stack.find(
        //@ts-expect-error route should be always available
        (layer) => layer.route.path === '/' && layer.route.methods.post,
      );

      expect(layer).toBeDefined();

      //@ts-expect-error handler should be always available
      const handler = layer.route.stack[0].handle;

      expect(handler).toBeDefined();

      req = {
        body: {
          action: 'Update',
          resource: {
            typeId: 'payment',
            obj: {
              id: '5c8b0375-305a-4f19-ae8e-07806b101999',
              version: 1,
              createdAt: '2024-07-04T14:07:35.625Z',
              lastModifiedAt: '2024-07-04T14:07:35.625Z',
              amountPlanned: {
                type: 'centPrecision',
                currencyCode: 'EUR',
                centAmount: 1000,
                fractionDigits: 2,
              },
              paymentStatus: {},
              transactions: [
                {
                  id: '199292919285',
                  type: 'Charge',
                  interactionId: 'tr_123123',
                  amount: {
                    type: 'centPrecision',
                    currencyCode: 'EUR',
                    centAmount: 1000,
                    fractionDigits: 2,
                  },
                  state: 'Success',
                },
                {
                  id: 'test_refund',
                  type: 'Refund',
                  amount: {
                    type: 'centPrecision',
                    currencyCode: 'EUR',
                    centAmount: 1000,
                    fractionDigits: 2,
                  },
                  state: 'Initial',
                },
              ],
              interfaceInteractions: [],
              paymentMethodInfo: {
                method: 'creditcard',
              },
            },
          },
        },
      };

      await handler(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.send).not.toHaveBeenCalled();
    });
  });

  describe('removed install/uninstall routes', () => {
    it.each(['/install', '/uninstall'])('should not register %s', (path) => {
      const layer = webhookRouter.stack.find((layer) => layer.route?.path === path);
      expect(layer).toBeUndefined();
    });
  });
});
