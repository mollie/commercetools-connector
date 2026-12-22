import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { request as httpRequest, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { createApp } from '../../src/app';
import { capturePaymentById } from '../../src/service/capture.service';
import CustomError from '../../src/errors/custom.error';

jest.mock('../../src/service/capture.service', () => ({
  capturePaymentById: jest.fn(),
}));

// The app listens on a random port; calls go through the real router, middleware and error handler
const call = (port: number, authorization?: string) =>
  new Promise<{ status: number; body: Record<string, unknown> }>((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: '/payments/payment-1/capture',
        headers: { 'Content-Type': 'application/json', ...(authorization ? { Authorization: authorization } : {}) },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => resolve({ status: res.statusCode as number, body: data ? JSON.parse(data) : {} }));
      },
    );
    req.on('error', reject);
    req.end(JSON.stringify({ description: 'Shipped' }));
  });

describe('POST /payments/:paymentId/capture', () => {
  let server: Server;
  let port: number;

  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('answers 401 without a token', async () => {
    const response = await call(port);

    expect(response.status).toBe(401);
    expect(capturePaymentById).not.toHaveBeenCalled();
  });

  it('captures with the caller token', async () => {
    (capturePaymentById as jest.Mock).mockReturnValueOnce(
      Promise.resolve({ paymentId: 'payment-1', molliePaymentId: 'tr_1', state: 'Success' }),
    );

    const response = await call(port, 'Bearer token');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ paymentId: 'payment-1', state: 'Success' });
    expect(capturePaymentById).toHaveBeenCalledWith('token', 'payment-1', 'Shipped');
  });

  it('passes service errors through with their status', async () => {
    (capturePaymentById as jest.Mock).mockImplementationOnce(async () => {
      throw new CustomError(403, 'Token is not allowed to update payments. It needs the scope manage_payments.');
    });

    const response = await call(port, 'Bearer token');

    expect(response.status).toBe(403);
    expect(response.body.message).toContain('manage_payments');
  });
});
