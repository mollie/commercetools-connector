import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Payment } from '@commercetools/platform-sdk';
import { createApiRootWithToken } from '../../src/client/create.client';
import { capturePaymentById } from '../../src/service/capture.service';
import CustomError from '../../src/errors/custom.error';

jest.mock('../../src/client/create.client', () => ({
  createApiRootWithToken: jest.fn(),
}));

const chargeAmount = { type: 'centPrecision', currencyCode: 'EUR', centAmount: 600, fractionDigits: 2 };
// Includes a 1.00 surcharge, like the Mollie payment
const authorizedAmount = { ...chargeAmount, centAmount: 700 };

const buildPayment = (
  chargeState: string,
  options: { authorized?: boolean; chargeCustom?: object; interface?: string } = {},
): Payment =>
  ({
    id: 'payment-1',
    version: 3,
    paymentMethodInfo: { paymentInterface: options.interface ?? 'mollie', method: 'riverty' },
    transactions: [
      {
        id: 'charge-1',
        type: 'Charge',
        state: chargeState,
        amount: chargeAmount,
        interactionId: 'tr_1',
        ...(options.chargeCustom ? { custom: options.chargeCustom } : {}),
      },
      ...(options.authorized === false
        ? []
        : [{ id: 'auth-1', type: 'Authorization', state: 'Success', amount: authorizedAmount, interactionId: 'tr_1' }]),
    ],
  }) as unknown as Payment;

type Outcome = Payment | { statusCode: number; message?: string };

const mockApi = (getResults: Outcome[], postResults: Outcome[] = []) => {
  const toExecute = (result: Outcome) => ({
    execute: jest.fn(async () => ('statusCode' in result ? Promise.reject(result) : { body: result })),
  });
  const get = jest.fn();
  getResults.forEach((result) => get.mockReturnValueOnce(toExecute(result)));
  const post = jest.fn();
  postResults.forEach((result) => post.mockReturnValueOnce(toExecute(result)));
  (createApiRootWithToken as jest.Mock).mockReturnValue({
    payments: () => ({ withId: () => ({ get, post }) }),
  });
  return { get, post };
};

const captureError = async (...args: Parameters<typeof capturePaymentById>) =>
  (await capturePaymentById(...args).catch((error) => error)) as CustomError;

describe('capturePaymentById', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('uses the caller token for all commercetools calls', async () => {
    mockApi([buildPayment('Pending')], [buildPayment('Success')]);

    await capturePaymentById('caller-token', 'payment-1');

    expect(createApiRootWithToken).toHaveBeenCalledWith('caller-token');
  });

  it('marks the pending charge for capture and returns the authorized amount', async () => {
    const { post } = mockApi([buildPayment('Pending')], [buildPayment('Success')]);

    const result = await capturePaymentById('token', 'payment-1', 'Shipped');

    expect(post).toHaveBeenCalledWith({
      body: {
        version: 3,
        actions: [
          {
            action: 'setTransactionCustomType',
            transactionId: 'charge-1',
            type: { typeId: 'type', key: 'sctm_transactions_custom_type' },
            fields: { sctm_should_capture: true, sctm_capture_description: 'Shipped' },
          },
        ],
      },
    });
    expect(result).toEqual({
      paymentId: 'payment-1',
      molliePaymentId: 'tr_1',
      amount: authorizedAmount,
      state: 'Success',
    });
  });

  it('sets the fields when the charge already has a custom type', async () => {
    const { post } = mockApi(
      [buildPayment('Pending', { chargeCustom: { fields: { surchargeAmountInCent: 100 } } })],
      [buildPayment('Success')],
    );

    await capturePaymentById('token', 'payment-1');

    const actions = (post.mock.calls[0][0] as { body: { actions: { action: string; name: string }[] } }).body.actions;
    expect(actions.map((action) => [action.action, action.name])).toEqual([
      ['setTransactionCustomField', 'sctm_should_capture'],
      ['setTransactionCustomField', 'sctm_capture_description'],
    ]);
  });

  it('answers an already captured payment like a successful capture, without updating it', async () => {
    const { post } = mockApi([buildPayment('Success')]);

    const result = await capturePaymentById('token', 'payment-1');

    expect(result).toEqual({
      paymentId: 'payment-1',
      molliePaymentId: 'tr_1',
      amount: authorizedAmount,
      state: 'Success',
    });
    expect(post).not.toHaveBeenCalled();
  });

  it('retries once after a concurrent modification and returns the capture of the other call', async () => {
    const { get, post } = mockApi(
      [buildPayment('Pending'), buildPayment('Success')],
      [{ statusCode: 409, message: 'Object has a different version' }],
    );

    const result = await capturePaymentById('token', 'payment-1');

    expect(get).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenCalledTimes(1);
    expect(result.state).toBe('Success');
  });

  it.each([
    [401, 401],
    [403, 403],
    [404, 404],
    [500, 500],
    [0, 502],
  ])('passes commercetools %s on reading the payment through as %s', async (ctStatus, status) => {
    mockApi([{ statusCode: ctStatus, message: 'commercetools message' }]);

    const error = await captureError('token', 'payment-1');

    expect(error.statusCode).toBe(status);
    expect(error.message).toBe('commercetools message');
  });

  it('passes a 403 on the update through when the token may read but not update payments', async () => {
    mockApi([buildPayment('Pending')], [{ statusCode: 403, message: 'Insufficient scope' }]);

    const error = await captureError('token', 'payment-1');

    expect(error.statusCode).toBe(403);
    expect(error.message).toBe('Insufficient scope');
  });

  it.each([
    ['not authorized', buildPayment('Pending', { authorized: false }), 409, 'not authorized'],
    ['not a Mollie payment', buildPayment('Pending', { interface: 'other' }), 400, 'not a Mollie payment'],
  ])('rejects a payment that is %s', async (_case, payment, status, message) => {
    const { post } = mockApi([payment]);

    const error = await captureError('token', 'payment-1');

    expect(error.statusCode).toBe(status);
    expect(error.message).toContain(message);
    expect(post).not.toHaveBeenCalled();
  });

  it('answers 409 with the extension message when the extension rejects the capture', async () => {
    mockApi(
      [buildPayment('Pending')],
      [{ statusCode: 400, message: 'Payment is not authorized or capture mode is not manual' }],
    );

    const error = await captureError('token', 'payment-1');

    expect(error.statusCode).toBe(409);
    expect(error.message).toBe('Payment is not authorized or capture mode is not manual');
  });

  it('captures and reports the authorized attempt, not an older one', async () => {
    const olderAttempt = [
      {
        id: 'charge-0',
        type: 'Charge',
        state: 'Failure',
        amount: chargeAmount,
        interactionId: 'tr_0',
        custom: { fields: { sctm_capture_errors: JSON.stringify({ errorMessage: 'older error' }) } },
      },
      { id: 'auth-0', type: 'Authorization', state: 'Failure', amount: chargeAmount, interactionId: 'tr_0' },
    ];
    const withOlderAttempt = (payment: Payment) =>
      ({ ...payment, transactions: [...olderAttempt, ...payment.transactions] }) as Payment;

    const { post } = mockApi(
      [withOlderAttempt(buildPayment('Pending'))],
      [
        withOlderAttempt(
          buildPayment('Failure', {
            chargeCustom: { fields: { sctm_capture_errors: JSON.stringify({ errorMessage: 'Mollie said no' }) } },
          }),
        ),
      ],
    );

    const error = await captureError('token', 'payment-1');

    expect(error.statusCode).toBe(502);
    expect(error.message).toContain('Mollie said no');
    expect(
      (post.mock.calls[0][0] as { body: { actions: { transactionId: string }[] } }).body.actions[0].transactionId,
    ).toBe('charge-1');

    mockApi([withOlderAttempt(buildPayment('Pending'))], [withOlderAttempt(buildPayment('Success'))]);

    const result = await capturePaymentById('token', 'payment-1');

    expect(result.amount).toEqual(authorizedAmount);
  });

  it('answers 502 with the Mollie error when the capture failed', async () => {
    mockApi(
      [buildPayment('Pending')],
      [
        buildPayment('Failure', {
          chargeCustom: { fields: { sctm_capture_errors: JSON.stringify({ errorMessage: 'Mollie said no' }) } },
        }),
      ],
    );

    const error = await captureError('token', 'payment-1');

    expect(error.statusCode).toBe(502);
    expect(error.message).toContain('Mollie said no');
  });
});
