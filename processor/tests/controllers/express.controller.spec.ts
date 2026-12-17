import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { NextFunction, Request, Response } from 'express';
import { shippingOptions } from '../../src/controllers/express.controller';
import { handleExpressShippingCallback } from '../../src/service/express.service';
import CustomError from '../../src/errors/custom.error';

jest.mock('../../src/service/express.service', () => ({
  handleExpressShippingCallback: jest.fn(),
}));

describe('Test express.controller.ts', () => {
  const res = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
  } as unknown as Response;
  const next = jest.fn() as unknown as NextFunction;

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should pass body, payment id and ref to the service and send its answer', async () => {
    const body = { options: [] };
    (handleExpressShippingCallback as jest.Mock).mockReturnValue(Promise.resolve({ statusCode: 200, body }));
    const req = { body: { sessionId: 'sess_1' }, query: { payment: 'payment-id', ref: 'token' } } as unknown as Request;

    await shippingOptions(req, res, next);

    expect(handleExpressShippingCallback).toHaveBeenCalledWith({ sessionId: 'sess_1' }, 'payment-id', 'token');
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(body);
  });

  it('should forward CustomErrors', async () => {
    const error = new CustomError(404, 'Unknown session');
    (handleExpressShippingCallback as jest.Mock).mockReturnValue(Promise.reject(error));

    await shippingOptions({ body: {}, query: {} } as unknown as Request, res, next);

    expect(next).toHaveBeenCalledWith(error);
  });

  it('should hide other errors behind a 500', async () => {
    (handleExpressShippingCallback as jest.Mock).mockReturnValue(Promise.reject(new Error('secret detail')));

    await shippingOptions({ body: {}, query: {} } as unknown as Request, res, next);

    expect(next).toHaveBeenCalledWith(new CustomError(500, 'SCTM - Express - Shipping callback failed'));
  });
});
