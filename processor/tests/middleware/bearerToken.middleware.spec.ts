import { describe, expect, it, jest } from '@jest/globals';
import { NextFunction, Request, Response } from 'express';
import { requireBearerToken } from '../../src/middleware/bearerToken.middleware';
import CustomError from '../../src/errors/custom.error';

const run = (authorization?: string) => {
  const next = jest.fn() as unknown as NextFunction & jest.Mock;
  const res = { locals: {} } as Response;
  requireBearerToken({ headers: { authorization } } as unknown as Request, res, next);
  return { error: next.mock.calls[0]?.[0] as CustomError | undefined, res, next };
};

describe('requireBearerToken', () => {
  it.each([undefined, '', 'Basic abc', 'Bearer', 'Bearer ', 'Bearer abc def'])(
    'rejects the header "%s" with 401',
    (header) => {
      const { error, res } = run(header);

      expect(error?.statusCode).toBe(401);
      expect(res.locals.accessToken).toBeUndefined();
    },
  );

  it.each(['Bearer token-123', 'bearer token-123', 'BEARER token-123'])('hands the token on for "%s"', (header) => {
    const { error, res, next } = run(header);

    expect(error).toBeUndefined();
    expect(next).toHaveBeenCalledWith();
    expect(res.locals.accessToken).toBe('token-123');
  });
});
