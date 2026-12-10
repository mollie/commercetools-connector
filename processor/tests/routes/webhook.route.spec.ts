import { describe, it, jest, beforeEach, expect } from '@jest/globals';
import { Request, Response, NextFunction } from 'express';
import webhookRouter from '../../src/routes/webhook.route';
import { handlePaymentLinkWebhook } from '../../src/service/paymentLink.service';

jest.mock('../../src/service/paymentLink.service', () => ({
  handlePaymentLinkWebhook: jest.fn(),
}));

describe('Test src/route/webhook.route.ts', () => {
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

  describe('GET /webhook/health-check', () => {
    it('should return 200 and "Webhook is running"', async () => {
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
      expect(res.send).toHaveBeenCalledWith('Webhook is running');
    });
  });

  describe('POST /webhook/', () => {
    it('should return 200', async () => {
      const layer = webhookRouter.stack.find(
        //@ts-expect-error route should be always available
        (layer) => layer.route.path === '/' && layer.route.methods.post,
      );

      expect(layer).toBeDefined();

      //@ts-expect-error handler should be always available
      const handler = layer.route.stack[0].handle;

      expect(handler).toBeDefined();

      await handler(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.send).toHaveBeenCalled();
    });

    it('should hand a payment link webhook with ctPaymentId to the payment link handler', async () => {
      const layer = webhookRouter.stack.find(
        //@ts-expect-error route should be always available
        (layer) => layer.route.path === '/' && layer.route.methods.post,
      );

      //@ts-expect-error handler should be always available
      const handler = layer.route.stack[0].handle;

      await handler(
        { body: { id: 'pl_4Y0eZitmBnQ6IDoMqZQKh' }, query: { ctPaymentId: 'ct-payment-id' } } as unknown as Request,
        res as Response,
        next,
      );

      expect(handlePaymentLinkWebhook).toHaveBeenCalledWith('pl_4Y0eZitmBnQ6IDoMqZQKh', 'ct-payment-id');
      expect(res.status).toHaveBeenCalledWith(200);
    });
  });
});
