import { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createMcSessionMiddleware } from '../../src/middleware/session.middleware';
import { errorMiddleware } from '../../src/middleware/error.middleware';
import CustomError from '../../src/errors/custom.error';
import { getPaymentExtensionUrl } from '../../src/commercetools/extensions.commercetools';

jest.mock('../../src/commercetools/extensions.commercetools');

const EXTENSION_URL = 'https://service-xyz.europe-west1.gcp.commercetools.app/processor';

const mockExtensionUrl = () => (getPaymentExtensionUrl as jest.Mock).mockResolvedValue(EXTENSION_URL as never);

const MC_HEADERS = { 'x-mc-api-cloud-identifier': 'gcp-eu', 'x-mc-api-forward-to-version': 'v2' };

const buildRequest = (headers: Record<string, string>) =>
  ({ headers, originalUrl: '/application/methods', url: '/methods', method: 'GET' }) as unknown as Request;

const buildResponse = () =>
  ({ status: jest.fn().mockReturnThis(), json: jest.fn(), send: jest.fn() }) as unknown as Response;

const runMiddleware = async (headers: Record<string, string>, middleware = createMcSessionMiddleware()) => {
  const req = buildRequest(headers);
  const res = buildResponse();
  const next = jest.fn() as unknown as NextFunction;

  await middleware(req, res, next);

  return { req, res, next };
};

const firstNextArg = (next: NextFunction) => (next as jest.Mock).mock.calls[0][0];

describe('createMcSessionMiddleware', () => {
  beforeEach(() => {
    mockExtensionUrl();
  });

  it.each([
    ['no MC proxy headers', {}],
    ['no authorization header', MC_HEADERS],
    ['a malformed token', { ...MC_HEADERS, authorization: 'Bearer invalid-token' }],
  ])('rejects a request with %s as CustomError 401', async (_case, headers) => {
    const { next } = await runMiddleware(headers);

    expect(next).toHaveBeenCalledTimes(1);
    const error = firstNextArg(next) as CustomError;
    expect(error).toBeInstanceOf(CustomError);
    expect(error.statusCode).toBe(401);
  });

  it('turns the rejection into a 401 response without method data', async () => {
    const { req, res, next } = await runMiddleware({});

    errorMiddleware(firstNextArg(next) as never, req, res, jest.fn() as unknown as NextFunction);

    expect(res.status).toHaveBeenCalledWith(401);
    const body = (res.json as jest.Mock).mock.calls[0][0] as { message: string };
    expect(body.message).toBe('Unauthorized');
    expect(JSON.stringify(body)).not.toMatch(/pricing|minimumAmount|maximumAmount/);
  });

  it('passes an extension lookup failure on as a server error, not as 401', async () => {
    (getPaymentExtensionUrl as jest.Mock).mockRejectedValueOnce(
      new Error('Payment extension destination URL not found') as never,
    );

    const { req, res, next } = await runMiddleware({ ...MC_HEADERS, authorization: 'Bearer invalid-token' });
    const error = firstNextArg(next);

    expect(error).not.toBeInstanceOf(CustomError);
    errorMiddleware(error as never, req, res, jest.fn() as unknown as NextFunction);
    expect(res.status).toHaveBeenCalledWith(500);
  });

  it('retries the extension lookup after a failed one', async () => {
    (getPaymentExtensionUrl as jest.Mock).mockRejectedValueOnce(new Error('commercetools unavailable') as never);
    const middleware = createMcSessionMiddleware();

    const first = await runMiddleware({}, middleware);
    const second = await runMiddleware({}, middleware);

    expect(firstNextArg(first.next)).not.toBeInstanceOf(CustomError);
    expect(firstNextArg(second.next)).toEqual(expect.objectContaining({ statusCode: 401 }));
    expect(getPaymentExtensionUrl).toHaveBeenCalledTimes(2);
  });

  it('looks up the extension once and reuses the verifier', async () => {
    const middleware = createMcSessionMiddleware();

    await runMiddleware({}, middleware);
    await runMiddleware({}, middleware);

    expect(getPaymentExtensionUrl).toHaveBeenCalledTimes(1);
  });
});
