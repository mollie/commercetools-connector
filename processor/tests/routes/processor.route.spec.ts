import { describe, it, jest, beforeEach, expect, afterEach } from '@jest/globals';
import { Request, Response, NextFunction, Router } from 'express';
import webhookRouter from '../../src/routes/processor.route';
import { basicAuthMiddleware } from '../../src/middleware/basicAuth.middleware';
import { failedAuthRateLimiter } from '../../src/middleware/rateLimit.middleware';
import { mollieStatus } from '../../src/controllers/connector.controller';
import { readConfiguration } from '../../src/utils/config.utils';
import { buildExtensionAuthorizationHeader } from '../../src/utils/extensionAuth.utils';

const getPostRootHandlers = (router: Router) =>
  router.stack.find((layer) => layer.route?.path === '/')?.route?.stack.map((layer) => layer.handle) ?? [];

const getMollieStatusHandlers = (router: Router) =>
  router.stack.find((layer) => layer.route?.path === '/mollie/status')?.route?.stack.map((layer) => layer.handle) ?? [];

const loadRouterWithAuthMode = (authMode: string) => {
  const replacedAuthMode = jest.replaceProperty(process.env, 'AUTHENTICATION_MODE', authMode);
  let loaded = {} as { router: Router; middleware: typeof basicAuthMiddleware };

  try {
    jest.isolateModules(() => {
      loaded = {
        router: jest.requireActual<typeof import('../../src/routes/processor.route')>(
          '../../src/routes/processor.route',
        ).default,
        middleware: jest.requireActual<typeof import('../../src/middleware/basicAuth.middleware')>(
          '../../src/middleware/basicAuth.middleware',
        ).basicAuthMiddleware,
      };
    });
  } finally {
    replacedAuthMode.restore();
  }

  return loaded;
};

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

  describe('GET /processor/mollie/status', () => {
    it('should register the rate limiter and basicAuthMiddleware before mollieStatus', () => {
      const handlers = getMollieStatusHandlers(webhookRouter);

      expect(handlers).toHaveLength(3);
      expect(handlers[0]).toBe(failedAuthRateLimiter);
      expect(handlers[1]).toBe(basicAuthMiddleware);
      expect(handlers[2]).toBe(mollieStatus);
    });

    it('should return 401 without credentials', () => {
      const [, authHandler] = getMollieStatusHandlers(webhookRouter);
      req = { headers: {} };

      authHandler(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ error: 'Missing or invalid Authorization header' });
      expect(next).not.toHaveBeenCalled();
    });

    it('should return 401 for wrong credentials', () => {
      const [, authHandler] = getMollieStatusHandlers(webhookRouter);
      req = {
        headers: { authorization: `Basic ${Buffer.from('wrong-id:wrong-secret').toString('base64')}` },
      };

      authHandler(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ error: 'Invalid credentials' });
      expect(next).not.toHaveBeenCalled();
    });

    it('should return 401 for the commercetools client ID and client secret', () => {
      const [, authHandler] = getMollieStatusHandlers(webhookRouter);
      const { clientId, clientSecret } = readConfiguration().commerceTools;
      req = {
        headers: { authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}` },
      };

      authHandler(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ error: 'Invalid credentials' });
      expect(next).not.toHaveBeenCalled();
    });

    it('should call next() for valid credentials', () => {
      const [, authHandler] = getMollieStatusHandlers(webhookRouter);
      const { clientId, clientSecret } = readConfiguration().commerceTools;
      req = {
        headers: { authorization: buildExtensionAuthorizationHeader(clientId, clientSecret) },
      };

      authHandler(req as Request, res as Response, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).not.toHaveBeenCalled();
    });

    it.each(['0', '1'])(
      'should guard GET /mollie/status with basicAuthMiddleware when AUTHENTICATION_MODE is %s',
      (authMode) => {
        const { router, middleware } = loadRouterWithAuthMode(authMode);

        const handlers = getMollieStatusHandlers(router);

        expect(handlers).toHaveLength(3);
        expect(handlers[1]).toBe(middleware);
      },
    );
  });

  describe('POST /processor/', () => {
    it('should return 200', async () => {
      const layer = webhookRouter.stack.find(
        //@ts-expect-error route should be always available
        (layer) => layer.route.path === '/' && layer.route.methods.post,
      );

      expect(layer).toBeDefined();

      //@ts-expect-error handler should be always available
      const handler = layer.route.stack[2].handle;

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

    it('should always run basicAuthMiddleware and return 401 without credentials', () => {
      const [, authHandler] = getPostRootHandlers(webhookRouter);
      req = { headers: {} };

      authHandler(req as Request, res as Response, next);

      expect(authHandler).toBe(basicAuthMiddleware);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    });

    it('should return 401 for wrong credentials', () => {
      const [, authHandler] = getPostRootHandlers(webhookRouter);
      req = {
        headers: { authorization: `Basic ${Buffer.from('wrong-id:wrong-secret').toString('base64')}` },
      };

      authHandler(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ error: 'Invalid credentials' });
      expect(next).not.toHaveBeenCalled();
    });

    it('should return 401 for the commercetools client ID and client secret', () => {
      const [, authHandler] = getPostRootHandlers(webhookRouter);
      const { clientId, clientSecret } = readConfiguration().commerceTools;
      req = {
        headers: { authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}` },
      };

      authHandler(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ error: 'Invalid credentials' });
      expect(next).not.toHaveBeenCalled();
    });

    it('should call next() for the extension callback secret', () => {
      const [, authHandler] = getPostRootHandlers(webhookRouter);
      const { clientId, clientSecret } = readConfiguration().commerceTools;
      req = {
        headers: { authorization: buildExtensionAuthorizationHeader(clientId, clientSecret) },
      };

      authHandler(req as Request, res as Response, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).not.toHaveBeenCalled();
    });

    it.each(['0', '1'])('should guard POST / with basicAuthMiddleware when AUTHENTICATION_MODE is %s', (authMode) => {
      const { router, middleware } = loadRouterWithAuthMode(authMode);

      const handlers = getPostRootHandlers(router);

      expect(handlers).toHaveLength(3);
      expect(handlers[1]).toBe(middleware);
    });
  });

  describe('removed install/uninstall routes', () => {
    it.each(['/install', '/uninstall'])('should not register %s', (path) => {
      const layer = webhookRouter.stack.find((layer) => layer.route?.path === path);
      expect(layer).toBeUndefined();
    });
  });
});
