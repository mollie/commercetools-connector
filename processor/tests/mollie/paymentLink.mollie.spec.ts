import { afterEach, describe, expect, it, jest } from '@jest/globals';
import {
  archiveMolliePaymentLink,
  createMolliePaymentLink,
  getMolliePaymentLink,
  listMolliePaymentLinkPayments,
} from '../../src/mollie/paymentLink.mollie';
import { ClientDefaultError, ErrorResponse, ResponseValidationError } from 'mollie-api-typescript/models/errors';
import { PaymentLinkResponse$inboundSchema } from 'mollie-api-typescript/models';
import { CreatePaymentLinkRequest } from 'mollie-api-typescript/models/operations';
import CustomError from '../../src/errors/custom.error';
import { logger } from '../../src/utils/logger.utils';

const mockPaymentLinkCreate = jest.fn();
const mockPaymentLinkGet = jest.fn();
const mockPaymentLinkListPayments = jest.fn();
const mockPaymentLinkUpdate = jest.fn();

jest.mock('../../src/client/mollie.client', () => ({
  initMollieClient: jest.fn(() => ({
    paymentLinks: {
      create: mockPaymentLinkCreate,
      get: mockPaymentLinkGet,
      listPayments: mockPaymentLinkListPayments,
      update: mockPaymentLinkUpdate,
    },
  })),
}));

const createDefaultError = (status: number, body: string, contentType = 'application/hal+json'): ClientDefaultError =>
  new ClientDefaultError('API error occurred', {
    request: new Request('https://api.mollie.com/v2/payment-links'),
    response: new Response(body, { status, headers: { 'content-type': contentType } }),
    body,
  });

const createMollieApiError = (detail: string, field?: string): ErrorResponse =>
  Object.assign(Object.create(ErrorResponse.prototype), { message: detail, detail, field });

const paymentLink = {
  id: 'pl_12345',
  expiresAt: '2026-12-31T10:00:00+00:00',
  links: { paymentLink: { href: 'https://paymentlink.mollie.com/payment/pl_12345' } },
};

const createParams: CreatePaymentLinkRequest = {
  idempotencyKey: 'ct-payment-id_tr_12345',
  requestBody: {
    description: 'Order 1',
    amount: { currency: 'EUR', value: '10.00' },
    reusable: false,
  },
};

describe('createMolliePaymentLink', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should pass the params to the SDK and return the payment link', async () => {
    // @ts-expect-error: mockResolvedValue type
    mockPaymentLinkCreate.mockResolvedValue(paymentLink);

    const result = await createMolliePaymentLink(createParams);

    expect(mockPaymentLinkCreate).toHaveBeenCalledTimes(1);
    expect(mockPaymentLinkCreate).toHaveBeenCalledWith(createParams);
    expect(result).toEqual(paymentLink);
  });

  it('should throw a CustomError with the Mollie error detail', async () => {
    const mollieApiError = createMollieApiError('The amount is invalid', 'amount');
    // @ts-expect-error: mockRejectedValue type
    mockPaymentLinkCreate.mockRejectedValue(mollieApiError);

    const promise = createMolliePaymentLink(createParams);

    await expect(promise).rejects.toBeInstanceOf(CustomError);
    await expect(promise).rejects.toMatchObject({
      statusCode: 400,
      message: 'The amount is invalid (field: amount)',
    });
    expect(logger.error).toHaveBeenCalledWith(
      'SCTM - createMolliePaymentLink - error: The amount is invalid (field: amount)',
      { error: { message: 'The amount is invalid', field: 'amount' } },
    );
  });

  it('should throw a CustomError with the detail from the body of an unmapped Mollie error', async () => {
    const body = JSON.stringify({ status: 400, title: 'Bad Request', detail: 'The idempotency key was used before' });
    // @ts-expect-error: mockRejectedValue type
    mockPaymentLinkCreate.mockRejectedValue(createDefaultError(400, body));

    await expect(createMolliePaymentLink(createParams)).rejects.toMatchObject({
      statusCode: 400,
      message: 'The idempotency key was used before',
    });
    expect(logger.error).toHaveBeenCalledWith(
      'SCTM - createMolliePaymentLink - error: The idempotency key was used before',
      { error: expect.anything() },
    );
  });

  it('should add the field from the body of an unmapped Mollie error', async () => {
    const body = JSON.stringify({ status: 400, detail: 'The webhook URL is invalid', field: 'webhookUrl' });
    // @ts-expect-error: mockRejectedValue type
    mockPaymentLinkCreate.mockRejectedValue(createDefaultError(400, body));

    await expect(createMolliePaymentLink(createParams)).rejects.toMatchObject({
      message: 'The webhook URL is invalid (field: webhookUrl)',
    });
  });

  it.each([
    { name: 'no JSON body', body: '<html>Bad Gateway</html>', contentType: 'text/html' },
    { name: 'no detail in the body', body: JSON.stringify({ status: 503 }), contentType: 'application/hal+json' },
  ])('should throw the generic message for an unmapped Mollie error with $name', async ({ body, contentType }) => {
    // @ts-expect-error: mockRejectedValue type
    mockPaymentLinkCreate.mockRejectedValue(createDefaultError(502, body, contentType));

    await expect(createMolliePaymentLink(createParams)).rejects.toMatchObject({
      message: 'Mollie did not answer as expected.',
    });
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('SCTM - createMolliePaymentLink - failed with an unexpected error: ClientDefaultError'),
      { error: expect.anything() },
    );
  });

  it('should throw a CustomError for unknown errors', async () => {
    // @ts-expect-error: mockRejectedValue type
    mockPaymentLinkCreate.mockRejectedValue(new Error('socket hang up'));

    await expect(createMolliePaymentLink(createParams)).rejects.toMatchObject({
      statusCode: 400,
      message: 'Mollie did not answer as expected.',
    });
    expect(logger.error).toHaveBeenCalledWith(
      'SCTM - createMolliePaymentLink - failed with an unexpected error: Error: socket hang up',
      { error: expect.anything() },
    );
  });

  it('should log the failed fields when the Mollie response does not match the SDK schema', async () => {
    const cause = PaymentLinkResponse$inboundSchema.safeParse({}).error;
    const error = new ResponseValidationError('Response validation failed', {
      cause,
      rawValue: {},
      rawMessage: 'Response validation failed',
      request: new Request('https://api.mollie.com/v2/payment-links'),
      response: new Response('{}', { status: 201 }),
      body: '{}',
    });
    // @ts-expect-error: mockRejectedValue type
    mockPaymentLinkCreate.mockRejectedValue(error);

    await expect(createMolliePaymentLink(createParams)).rejects.toMatchObject({
      message: 'Mollie did not answer as expected.',
    });
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('[<root>.paidAt]: Required'), {
      error: expect.anything(),
    });
  });
});

describe('getMolliePaymentLink', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should get the payment link by id', async () => {
    // @ts-expect-error: mockResolvedValue type
    mockPaymentLinkGet.mockResolvedValue(paymentLink);

    const result = await getMolliePaymentLink('pl_12345');

    expect(mockPaymentLinkGet).toHaveBeenCalledWith({ paymentLinkId: 'pl_12345' });
    expect(result).toEqual(paymentLink);
  });

  it('should throw a CustomError with the Mollie error detail', async () => {
    // @ts-expect-error: mockRejectedValue type
    mockPaymentLinkGet.mockRejectedValue(createMollieApiError('Not found'));

    await expect(getMolliePaymentLink('pl_12345')).rejects.toMatchObject({
      statusCode: 400,
      message: 'Not found',
    });
  });
});

describe('listMolliePaymentLinkPayments', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should return the payments of the link from the first page', async () => {
    const payments = [{ id: 'tr_paid', status: 'paid', amount: { currency: 'EUR', value: '10.00' } }];
    // @ts-expect-error: mockResolvedValue type
    mockPaymentLinkListPayments.mockResolvedValue({ result: { count: 1, embedded: { payments } } });

    const result = await listMolliePaymentLinkPayments('pl_12345');

    expect(mockPaymentLinkListPayments).toHaveBeenCalledWith({ paymentLinkId: 'pl_12345' });
    expect(result).toEqual(payments);
  });

  it('should return an empty list when the response has no payments', async () => {
    // @ts-expect-error: mockResolvedValue type
    mockPaymentLinkListPayments.mockResolvedValue({ result: { count: 0, embedded: {} } });

    const result = await listMolliePaymentLinkPayments('pl_12345');

    expect(result).toEqual([]);
  });

  it('should throw a CustomError with the Mollie error detail', async () => {
    // @ts-expect-error: mockRejectedValue type
    mockPaymentLinkListPayments.mockRejectedValue(createMollieApiError('Not found'));

    await expect(listMolliePaymentLinkPayments('pl_12345')).rejects.toMatchObject({
      statusCode: 400,
      message: 'Not found',
    });
  });
});

describe('archiveMolliePaymentLink', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should archive the payment link', async () => {
    // @ts-expect-error: mockResolvedValue type
    mockPaymentLinkUpdate.mockResolvedValue({ ...paymentLink, archived: true });

    await archiveMolliePaymentLink('pl_12345');

    expect(mockPaymentLinkUpdate).toHaveBeenCalledWith({
      paymentLinkId: 'pl_12345',
      requestBody: { archived: true },
    });
  });

  it('should throw a CustomError with the Mollie error detail', async () => {
    // @ts-expect-error: mockRejectedValue type
    mockPaymentLinkUpdate.mockRejectedValue(createMollieApiError('Not found'));

    await expect(archiveMolliePaymentLink('pl_12345')).rejects.toMatchObject({
      statusCode: 400,
      message: 'Not found',
    });
  });
});
