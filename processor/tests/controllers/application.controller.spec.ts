import { describe, jest, it, expect, beforeEach } from '@jest/globals';
import { Request, Response } from 'express';
import { getMethods } from '../../src/controllers/application.controller';

global.fetch = jest.fn() as unknown as typeof fetch;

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
    const detail = 'The locale is invalid';
    const mollieError = {
      status: 400,
      title: 'Bad Request',
      detail,
      _links: { documentation: { href: 'https://docs.mollie.com', type: 'text/html' } },
    };

    (fetch as unknown as jest.Mock).mockImplementation(async () =>
      Promise.resolve(
        new Response(JSON.stringify(mollieError), {
          status: 400,
          headers: { 'Content-Type': 'application/hal+json' },
        }),
      ),
    );

    await getMethods({} as Request, res as Response);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      errors: [expect.objectContaining({ message: `SCTM - getAllPaymentMethods - error: ${detail}` })],
    });
  });
});
