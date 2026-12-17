import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import express, { RequestHandler } from 'express';
import { AddressInfo } from 'net';
import { Server, request } from 'http';
import { readConfiguration } from '../../src/utils/config.utils';
import { buildExtensionAuthorizationHeader } from '../../src/utils/extensionAuth.utils';

const MAX_FAILED_AUTH_PER_WINDOW = 20;

type TestResponse = { status: number; body: string };

const loadFreshLimiter = (): RequestHandler => {
  let limiter!: RequestHandler;
  jest.isolateModules(() => {
    limiter = jest.requireActual<typeof import('../../src/middleware/rateLimit.middleware')>(
      '../../src/middleware/rateLimit.middleware',
    ).failedAuthRateLimiter;
  });
  return limiter;
};

const startServer = (limiter: RequestHandler): Promise<Server> => {
  const app = express();
  app.use(limiter);
  app.get('/ok', (req, res) => res.status(200).json({}));
  app.get('/unauthorized', (req, res) => res.status(401).json({}));
  app.get('/bad-request', (req, res) => res.status(400).json({}));

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
};

const get = (server: Server, path: string, headers: Record<string, string> = {}): Promise<TestResponse> =>
  new Promise((resolve, reject) => {
    const { port } = server.address() as AddressInfo;
    const req = request({ host: '127.0.0.1', port, path, headers }, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode as number, body }));
    });
    req.on('error', reject);
    req.end();
  });

const sendSequentially = async (server: Server, path: string, times: number) => {
  for (let i = 0; i < times; i++) {
    await get(server, path);
  }
};

describe('failedAuthRateLimiter', () => {
  let server: Server;

  beforeEach(async () => {
    server = await startServer(loadFreshLimiter());
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('should return 429 after the limit of 401 responses is reached', async () => {
    await sendSequentially(server, '/unauthorized', MAX_FAILED_AUTH_PER_WINDOW);

    const blocked = await get(server, '/ok');

    expect(blocked.status).toBe(429);
    expect(JSON.parse(blocked.body)).toEqual({ error: 'Too many failed authorization attempts' });
  });

  it('should not count responses other than 401', async () => {
    await sendSequentially(server, '/bad-request', MAX_FAILED_AUTH_PER_WINDOW + 5);
    await sendSequentially(server, '/ok', MAX_FAILED_AUTH_PER_WINDOW + 5);

    const response = await get(server, '/ok');

    expect(response.status).toBe(200);
  });

  it('should let requests with valid extension credentials pass after the limit is reached', async () => {
    const { clientId, clientSecret } = readConfiguration().commerceTools;
    await sendSequentially(server, '/unauthorized', MAX_FAILED_AUTH_PER_WINDOW);

    const response = await get(server, '/ok', {
      authorization: buildExtensionAuthorizationHeader(clientId, clientSecret),
    });

    expect(response.status).toBe(200);
  });
});
