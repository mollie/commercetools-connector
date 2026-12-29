import { jest, expect, describe, it, afterEach } from '@jest/globals';
import {
  cancelPayment,
  createMolliePayment,
  createPaymentWithCustomMethod,
  getPaymentById,
  listPaymentMethods,
  getApplePaySession,
  releaseAuthorizationPayment,
  getAllPaymentMethods,
  createCapturePayment,
  createMollieSession,
  getMollieSession,
  updatePaymentWebhookUrl,
} from '../../src/mollie/payment.mollie';
import { Locale, SessionRequest } from 'mollie-api-typescript/models';
import { ClientDefaultError, ErrorResponse } from 'mollie-api-typescript/models/errors';
import { MethodsListParams, PaymentCreateParams } from '../../src/types/mollie.types';
import { logger } from '../../src/utils/logger.utils';
import CustomError from '../../src/errors/custom.error';
import { MOLLIE_AGENT_INFO, MOLLIE_REQUEST_TIMEOUT_MS, VERSION_STRING } from '../../src/utils/constant.utils';
import { getApiKey } from '../../src/utils/config.utils';

const USER_AGENT = `${VERSION_STRING} ${MOLLIE_AGENT_INFO}`;

const mockPaymentsCreate = jest.fn();
const mockPaymentsGet = jest.fn();
const mockPaymentsList = jest.fn();
const mockPaymentCancel = jest.fn();
const mockPaymentsUpdate = jest.fn();
const mockPaymentReleaseAuthorization = jest.fn();
const mockRequestPaymentSession = jest.fn();
const mockMethodsAll = jest.fn();
const mockCapturesCreate = jest.fn();
const mockSessionsCreate = jest.fn();
const mockSessionsGet = jest.fn();

jest.mock('../../src/client/mollie.client', () => ({
  initMollieClient: jest.fn(() => ({
    payments: {
      create: mockPaymentsCreate,
      get: mockPaymentsGet,
      cancel: mockPaymentCancel,
      update: mockPaymentsUpdate,
      releaseAuthorization: mockPaymentReleaseAuthorization,
    },
    methods: {
      list: mockPaymentsList,
      all: mockMethodsAll,
    },
    captures: {
      create: mockCapturesCreate,
    },
    checkoutSessions: {
      create: mockSessionsCreate,
      get: mockSessionsGet,
    },
  })),
  initMollieClientForApplePaySession: jest.fn(() => ({
    wallets: {
      requestApplePaySession: mockRequestPaymentSession,
    },
  })),
}));

const createMollieApiError = (detail: string, properties: Record<string, unknown> = {}): ErrorResponse =>
  Object.assign(Object.create(ErrorResponse.prototype), { message: detail, detail, ...properties });

global.fetch = jest.fn() as unknown as typeof fetch;

describe('createMolliePayment', () => {
  afterEach(() => {
    jest.clearAllMocks(); // Clear all mocks after each test
  });

  it('should call payments.create with the correct parameters', async () => {
    const paymentParams: PaymentCreateParams = {
      amount: {
        value: '10.00',
        currency: 'EUR',
      },
      description: 'Test payment',
    };

    await createMolliePayment(paymentParams);

    expect(mockPaymentsCreate).toHaveBeenCalledTimes(1);
    expect(mockPaymentsCreate).toHaveBeenCalledWith({ include: undefined, paymentRequest: paymentParams });
  });

  it('should send include as query parameter and the rest as payment request', async () => {
    const paymentParams: PaymentCreateParams = {
      amount: {
        value: '10.00',
        currency: 'EUR',
      },
      description: 'Test payment',
      include: 'details.qrCode',
    };

    await createMolliePayment(paymentParams);

    expect(mockPaymentsCreate).toHaveBeenCalledWith({
      include: 'details.qrCode',
      paymentRequest: { amount: paymentParams.amount, description: 'Test payment' },
    });
  });

  it('should throw MollieApiError', async () => {
    const paymentParams: PaymentCreateParams = {
      amount: {
        value: '10.00',
        currency: 'EUR',
      },
      description: 'Test payment',
    };

    mockPaymentsCreate.mockImplementation(() => {
      throw createMollieApiError('Bad request', { statusCode: 400, field: 'Test' });
    });

    try {
      await createMolliePayment(paymentParams);
    } catch (error: any) {
      expect(error.message).toBe(`SCTM - createMolliePayment - error: Bad request, field: Test`);
      expect(error.statusCode).toBe(400);
      expect(mockPaymentsCreate).toHaveBeenCalledTimes(1);
      expect(mockPaymentsCreate).toHaveBeenCalledWith({ include: undefined, paymentRequest: paymentParams });
      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(logger.error).toHaveBeenCalledWith(`SCTM - createMolliePayment - error: Bad request, field: Test`, {
        error: { message: 'Bad request', statusCode: 400, field: 'Test' },
      });
    }
  });

  it('should throw other exception', async () => {
    const paymentParams: PaymentCreateParams = {
      amount: {
        value: '10.00',
        currency: 'EUR',
      },
      description: 'Test payment',
    };

    mockPaymentsCreate.mockImplementation(() => {
      throw new Error('Unknown error');
    });

    try {
      await createMolliePayment(paymentParams);
    } catch (error: any) {
      expect(error.message).toBe(`SCTM - createMolliePayment - Failed to create payment with unknown errors`);
      expect(mockPaymentsCreate).toHaveBeenCalledTimes(1);
      expect(mockPaymentsCreate).toHaveBeenCalledWith({ include: undefined, paymentRequest: paymentParams });
      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(logger.error).toHaveBeenCalledWith(
        'SCTM - createMolliePayment - Failed to create payment with unknown errors',
        {
          error: { message: 'Unknown error' },
        },
      );
    }
  });
});

describe('createPaymentWithCustomMethod', () => {
  afterEach(() => {
    jest.clearAllMocks(); // Clear all mocks after each test
  });

  it('should call fetch with the correct parameters', async () => {
    const paymentParams: PaymentCreateParams = {
      amount: {
        value: '10.00',
        currency: 'EUR',
      },
      description: 'Test payment',
    };

    const createPaymentEndpoint = 'https://api.mollie.com/v2/payments';
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${getApiKey()}`,
      'User-Agent': USER_AGENT,
    };

    (fetch as unknown as jest.Mock).mockImplementation(async () =>
      Promise.resolve({
        json: () =>
          Promise.resolve({
            id: 'tr_custom',
            createdAt: '2026-12-08T10:00:00+00:00',
            method: 'blik',
            _links: { checkout: { href: 'https://www.mollie.com/checkout/tr_custom' } },
          }),
        headers: new Headers(),
        ok: true,
        redirected: false,
        status: 201,
        statusText: 'OK',
        url: '',
      }),
    );

    const payment = await createPaymentWithCustomMethod(paymentParams);

    expect(payment).toEqual({
      id: 'tr_custom',
      createdAt: '2026-12-08T10:00:00+00:00',
      method: 'blik',
      links: { checkout: { href: 'https://www.mollie.com/checkout/tr_custom' } },
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(createPaymentEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(paymentParams),
      signal: expect.any(AbortSignal),
    });
  });

  it('should log error if Mollie API returns an error', async () => {
    const paymentParams: PaymentCreateParams = {
      amount: {
        value: '10.00',
        currency: 'EUR',
      },
      description: 'Test payment',
    };

    const createPaymentEndpoint = 'https://api.mollie.com/v2/payments';
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${getApiKey()}`,
      'User-Agent': USER_AGENT,
    };

    const response = {
      data: {
        detail: 'Something went wrong',
        field: 'amount',
      },
    };

    const errorMessage = `SCTM - createPaymentWithCustomMethod - error: ${response.data.detail}, field: ${response.data.field}`;

    (fetch as unknown as jest.Mock).mockImplementation(async () =>
      Promise.resolve({
        json: () =>
          Promise.resolve({
            detail: 'Something went wrong',
            field: 'amount',
          }),
        headers: new Headers(),
        ok: false,
        redirected: false,
        status: 422,
        statusText: 'OK',
        url: '',
      }),
    );

    try {
      await createPaymentWithCustomMethod(paymentParams);
    } catch (error: unknown) {
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenCalledWith(createPaymentEndpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(paymentParams),
        signal: expect.any(AbortSignal),
      });

      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(logger.error).toHaveBeenCalledWith(errorMessage, { field: 'amount' });

      expect(error).toBeInstanceOf(CustomError);
      expect((error as CustomError).statusCode).toBe(400);
      expect((error as CustomError).message).toBe(errorMessage);
    }
  });

  it('should throw a general error when the request failed with status neither 422 nor 503', async () => {
    const paymentParams: PaymentCreateParams = {
      amount: {
        value: '10.00',
        currency: 'EUR',
      },
      description: 'Test payment',
    };

    const createPaymentEndpoint = 'https://api.mollie.com/v2/payments';
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${getApiKey()}`,
      'User-Agent': USER_AGENT,
    };

    const response = {
      detail: 'Something went wrong',
      field: 'amount',
      extra: 'testing',
      title: 'mollie',
    };

    const errorMessage = 'SCTM - createPaymentWithCustomMethod - Failed to create a payment with unknown errors';

    (fetch as unknown as jest.Mock).mockImplementation(async () =>
      Promise.resolve({
        json: () => Promise.resolve(response),
        headers: new Headers(),
        ok: false,
        redirected: false,
        status: 500,
        statusText: 'Failed',
        url: '',
      }),
    );

    try {
      await createPaymentWithCustomMethod(paymentParams);
    } catch (error: any) {
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenCalledWith(createPaymentEndpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(paymentParams),
        signal: expect.any(AbortSignal),
      });

      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(logger.error).toHaveBeenCalledWith(errorMessage, { title: 'mollie', field: 'amount' });
      expect(JSON.stringify((logger.error as jest.Mock).mock.calls)).not.toContain(response.extra);

      expect(error).toBeInstanceOf(CustomError);
      expect((error as CustomError).statusCode).toBe(400);
      expect((error as CustomError).message).toBe(errorMessage);
    }
  });

  it('should throw a general error when the an exception is thrown somewhere in the process', async () => {
    const paymentParams: PaymentCreateParams = {
      amount: {
        value: '10.00',
        currency: 'EUR',
      },
      description: 'Test payment',
    };

    const createPaymentEndpoint = 'https://api.mollie.com/v2/payments';
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${getApiKey()}`,
      'User-Agent': USER_AGENT,
    };

    const errorMessage = 'SCTM - createPaymentWithCustomMethod - Failed to create a payment with unknown errors';

    const generalError = new Error('General error');

    (fetch as unknown as jest.Mock).mockImplementation(async () => {
      throw generalError;
    });

    try {
      await createPaymentWithCustomMethod(paymentParams);
    } catch (error: any) {
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenCalledWith(createPaymentEndpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(paymentParams),
        signal: expect.any(AbortSignal),
      });

      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(logger.error).toHaveBeenCalledWith(errorMessage, { error: { message: generalError.message } });

      expect(error).toBeInstanceOf(CustomError);
      expect((error as CustomError).statusCode).toBe(400);
      expect((error as CustomError).message).toBe(errorMessage);
    }
  });

  it('should throw a general error when Mollie returns a non-JSON error body', async () => {
    const paymentParams: PaymentCreateParams = {
      amount: {
        value: '10.00',
        currency: 'EUR',
      },
      description: 'Test payment',
    };

    const errorMessage = 'SCTM - createPaymentWithCustomMethod - Failed to create a payment with unknown errors';

    (fetch as unknown as jest.Mock).mockImplementation(async () =>
      Promise.resolve({
        json: () => Promise.reject(new SyntaxError('Unexpected token < in JSON at position 0')),
        ok: false,
        status: 502,
      }),
    );

    const error = await createPaymentWithCustomMethod(paymentParams).catch((e: unknown) => e);

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(CustomError);
    expect((error as CustomError).statusCode).toBe(400);
    expect((error as CustomError).message).toBe(errorMessage);
  });

  it('should abort the request after the Mollie request timeout and throw a general error', async () => {
    const paymentParams: PaymentCreateParams = {
      amount: {
        value: '10.00',
        currency: 'EUR',
      },
      description: 'Test payment',
    };
    const errorMessage = 'SCTM - createPaymentWithCustomMethod - Failed to create a payment with unknown errors';
    const timeoutSpy = jest.spyOn(AbortSignal, 'timeout');

    (fetch as unknown as jest.Mock).mockImplementation(async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    });

    try {
      const error = await createPaymentWithCustomMethod(paymentParams).catch((e: unknown) => e);

      expect(timeoutSpy).toHaveBeenCalledWith(MOLLIE_REQUEST_TIMEOUT_MS);
      expect(fetch).toHaveBeenCalledWith(
        'https://api.mollie.com/v2/payments',
        expect.objectContaining({ signal: timeoutSpy.mock.results[0].value }),
      );
      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(error).toBeInstanceOf(CustomError);
      expect((error as CustomError).message).toBe(errorMessage);
    } finally {
      timeoutSpy.mockRestore();
    }
  });
});

describe('getAllPaymentMethods', () => {
  const options = { locale: Locale.EnUS, include: 'pricing' };
  const methods = [{ resource: 'method', id: 'ideal' }];

  afterEach(() => {
    jest.clearAllMocks(); // Clear all mocks after each test
  });

  it('should return the Mollie methods in the raw Mollie response shape', async () => {
    // @ts-expect-error: mockResolvedValue type
    mockMethodsAll.mockResolvedValue({ count: 1, embedded: { methods }, links: {} });

    const result = await getAllPaymentMethods(options);

    expect(mockMethodsAll).toHaveBeenCalledWith(options);
    expect(result).toEqual({ count: 1, _embedded: { methods } });
  });

  it('should throw a CustomError with the Mollie detail when Mollie returns an API error', async () => {
    const detail = 'The locale is invalid';
    const errorMessage = `SCTM - getAllPaymentMethods - error: ${detail}`;
    // @ts-expect-error: mockRejectedValue type
    mockMethodsAll.mockRejectedValue(createMollieApiError(detail, { statusCode: 400 }));

    const error = await getAllPaymentMethods(options).catch((e: unknown) => e);

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(errorMessage, { error: { message: detail, statusCode: 400 } });
    expect(error).toBeInstanceOf(CustomError);
    expect((error as CustomError).statusCode).toBe(400);
    expect((error as CustomError).message).toBe(errorMessage);
  });

  it('should throw a general error when an unknown exception is thrown', async () => {
    const unknownErrorMessage = 'SCTM - getAllPaymentMethods - Failed to get all payment methods with unknown errors';
    const networkError = new Error('getaddrinfo ENOTFOUND api.mollie.com');
    // @ts-expect-error: mockRejectedValue type
    mockMethodsAll.mockRejectedValue(networkError);

    const error = await getAllPaymentMethods(options).catch((e: unknown) => e);

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(unknownErrorMessage, { error: { message: networkError.message } });
    expect(error).toBeInstanceOf(CustomError);
    expect((error as CustomError).message).toBe(unknownErrorMessage);
  });
});

describe('getPaymentById', () => {
  afterEach(() => {
    jest.clearAllMocks(); // Clear all mocks after each test
  });

  it('should call payments.get with the correct parameters', async () => {
    const paymentId = 'tr_test';

    await getPaymentById(paymentId);

    expect(mockPaymentsGet).toHaveBeenCalledTimes(1);
    expect(mockPaymentsGet).toHaveBeenCalledWith({ paymentId });
  });
});

describe('listPaymentMethods', () => {
  it('should return the correct list of payment methods', async () => {
    const mockOption: MethodsListParams = {
      amount: {
        value: '10.00',
        currency: 'EUR',
      },
      resource: 'payments',
    };
    const methods = [{ resource: 'method', id: 'ideal' }];
    // @ts-expect-error: mockResolvedValue type
    mockPaymentsList.mockResolvedValue({ count: 1, embedded: { methods }, links: {} });

    const result = await listPaymentMethods(mockOption);

    expect(result).toEqual(methods);
    expect(mockPaymentsList).toHaveBeenCalledTimes(1);
    expect(mockPaymentsList).toHaveBeenCalledWith(mockOption);
  });

  it('should throw MollieApiError', async () => {
    const mockOption: MethodsListParams = {
      amount: {
        value: '10.00',
        currency: 'EUR',
      },
      resource: 'payments',
    };

    mockPaymentsList.mockImplementation(() => {
      throw createMollieApiError('Bad request', { statusCode: 400, field: 'Test' });
    });

    try {
      await listPaymentMethods(mockOption);
    } catch (error: any) {
      expect(error.message).toBe(`SCTM - listPaymentMethods - error: Bad request, field: Test`);
      expect(error.statusCode).toBe(400);
      expect(mockPaymentsList).toHaveBeenCalledTimes(1);
      expect(mockPaymentsList).toHaveBeenCalledWith(mockOption);
      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(logger.error).toHaveBeenCalledWith('SCTM - listPaymentMethods - error: Bad request, field: Test', {
        error: { message: 'Bad request', statusCode: 400, field: 'Test' },
      });
    }
  });

  it('should throw throw other exception', async () => {
    const mockOption: MethodsListParams = {
      amount: {
        value: '10.00',
        currency: 'EUR',
      },
      resource: 'payments',
    };

    mockPaymentsList.mockImplementation(() => {
      throw new Error('Unknown error');
    });

    try {
      await listPaymentMethods(mockOption);
    } catch (error: any) {
      expect(error.message).toBe(`SCTM - listPaymentMethods - Failed to list payments with unknown errors`);
      expect(error.statusCode).toBe(400);
      expect(mockPaymentsList).toHaveBeenCalledTimes(1);
      expect(mockPaymentsList).toHaveBeenCalledWith(mockOption);
      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(logger.error).toHaveBeenCalledWith(
        'SCTM - listPaymentMethods - Failed to list payments with unknown errors',
        {
          error: { message: 'Unknown error' },
        },
      );
    }
  });
});

describe('cancelPayment', () => {
  afterEach(() => {
    jest.clearAllMocks(); // Clear all mocks after each test
  });

  it('should call cancel payment with the correct parameters', async () => {
    await cancelPayment('tr_WDqYK6vllg');

    expect(mockPaymentCancel).toHaveBeenCalledTimes(1);
    expect(mockPaymentCancel).toHaveBeenCalledWith({ paymentId: 'tr_WDqYK6vllg' });
  });

  it('should be able to return a proper error message when error is an instance of ErrorResponse occurred', async () => {
    const errorMessage = 'Something wrong happened';
    const mollieApiError = createMollieApiError(errorMessage, { field: 'paymentId' });

    (mockPaymentCancel as jest.Mock).mockImplementation(() => {
      throw mollieApiError;
    });

    try {
      await cancelPayment('tr_WDqYK6vllg');
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(CustomError);
      expect(logger.error).toBeCalledTimes(1);
      expect(logger.error).toBeCalledWith(`SCTM - cancelPayment - error: ${errorMessage}, field: paymentId`, {
        error: { message: errorMessage, field: 'paymentId' },
      });
    }
  });

  it('should be able to return a proper error message when error is not an instance of ErrorResponse occurred', async () => {
    const unexpectedError = new CustomError(400, 'dummy message');

    (mockPaymentCancel as jest.Mock).mockImplementation(() => {
      throw unexpectedError;
    });

    try {
      await cancelPayment('tr_WDqYK6vllg');
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(CustomError);
      expect(logger.error).toBeCalledTimes(1);
      expect(logger.error).toBeCalledWith('SCTM - cancelPayment - Failed to cancel payments with unknown errors', {
        error: { message: unexpectedError.message, statusCode: 400 },
      });
    }
  });

  it('should treat a 202 response without body as a successful cancel', async () => {
    const unexpectedError = Object.assign(Object.create(ClientDefaultError.prototype), { statusCode: 202 });

    (mockPaymentCancel as jest.Mock).mockImplementation(() => {
      throw unexpectedError;
    });

    const response = await cancelPayment('tr_WDqYK6vllg');
    expect(response).toBe(undefined);
    expect(logger.error).toBeCalledTimes(0);
  });
});

describe('getApplePaySession', () => {
  afterEach(() => {
    jest.clearAllMocks(); // Clear all mocks after each test
  });

  it('should call getApplePaySession with the correct parameters', async () => {
    await getApplePaySession({
      domain: 'pay.mywebshop.com',
      validationUrl: 'https://apple-pay-gateway-cert.apple.com/paymentservices/paymentSession',
    });

    expect(mockRequestPaymentSession).toHaveBeenCalledTimes(1);
    expect(mockRequestPaymentSession).toHaveBeenCalledWith({
      requestBody: {
        domain: 'pay.mywebshop.com',
        validationUrl: 'https://apple-pay-gateway-cert.apple.com/paymentservices/paymentSession',
      },
    });
  });

  it('should be able to return a proper error message when error which is an instance of ErrorResponse occurred', async () => {
    const errorMessage = 'Something wrong happened';
    const mollieApiError = createMollieApiError(errorMessage, { field: 'validationUrl' });

    (mockRequestPaymentSession as jest.Mock).mockImplementation(() => {
      throw mollieApiError;
    });

    try {
      await getApplePaySession({
        domain: 'pay.mywebshop.com',
        validationUrl: '',
      });
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(CustomError);
      expect(logger.error).toBeCalledTimes(1);
      expect(logger.error).toBeCalledWith(`SCTM - getApplePaySession - error: ${errorMessage}, field: validationUrl`, {
        error: { message: errorMessage, field: 'validationUrl' },
      });
    }
  });

  it('should be able to return a proper error message when error which is not an instance of ErrorResponse occurred', async () => {
    const unexpectedError = new CustomError(400, 'dummy message');

    (mockRequestPaymentSession as jest.Mock).mockImplementation(() => {
      throw unexpectedError;
    });

    try {
      await getApplePaySession({
        domain: '',
        validationUrl: '',
      });
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(CustomError);
      expect(logger.error).toBeCalledTimes(1);
      expect(logger.error).toBeCalledWith(
        'SCTM - getApplePaySession - Failed to get ApplePay session with unknown errors',
        {
          error: { message: unexpectedError.message, statusCode: 400 },
        },
      );
    }
  });
});

describe('releaseAuthorizationPayment', () => {
  const molliePaymentId = 'tr_test';

  afterEach(() => {
    jest.clearAllMocks(); // Clear all mocks after each test
  });

  it('should release the authorization through the Mollie client', async () => {
    (mockPaymentReleaseAuthorization as jest.Mock).mockImplementation(async () => true);

    await releaseAuthorizationPayment(molliePaymentId);

    expect(mockPaymentReleaseAuthorization).toHaveBeenCalledTimes(1);
    expect(mockPaymentReleaseAuthorization).toHaveBeenCalledWith({ paymentId: molliePaymentId });
    expect(fetch).not.toHaveBeenCalled();
    expect(logger.debug).toHaveBeenCalledWith(
      `SCTM - releaseAuthorizationPayment - Authorization payment released successfully for payment ${molliePaymentId}`,
    );
  });

  it('should throw a CustomError with the Mollie message when Mollie rejects the release', async () => {
    const mollieMessage = 'The pre-authorized payment has already been reversed';
    const errorMessage = `SCTM - releaseAuthorizationPayment - error: ${mollieMessage}`;

    (mockPaymentReleaseAuthorization as jest.Mock).mockImplementation(async () => {
      throw createMollieApiError(mollieMessage, { field: '', statusCode: 400 });
    });

    const error = await releaseAuthorizationPayment(molliePaymentId).catch((e: unknown) => e);

    expect(mockPaymentReleaseAuthorization).toHaveBeenCalledWith({ paymentId: molliePaymentId });
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(errorMessage, {
      error: { message: mollieMessage, field: '', statusCode: 400 },
    });
    expect(error).toBeInstanceOf(CustomError);
    expect((error as CustomError).statusCode).toBe(400);
    expect((error as CustomError).message).toBe(errorMessage);
  });

  it('should throw a general error when an unknown exception is thrown', async () => {
    const errorMessage =
      'SCTM - releaseAuthorizationPayment - Failed to release authorization payment with unknown errors';
    const generalError = new Error('General error');

    (mockPaymentReleaseAuthorization as jest.Mock).mockImplementation(async () => {
      throw generalError;
    });

    const error = await releaseAuthorizationPayment(molliePaymentId).catch((e: unknown) => e);

    expect(mockPaymentReleaseAuthorization).toHaveBeenCalledWith({ paymentId: molliePaymentId });
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(errorMessage, { error: { message: generalError.message } });
    expect(error).toBeInstanceOf(CustomError);
    expect((error as CustomError).statusCode).toBe(400);
    expect((error as CustomError).message).toBe(errorMessage);
  });
});

describe('createCapturePayment', () => {
  const captureParams = {
    paymentId: 'tr_test',
    amount: { currency: 'EUR', value: '10.00' },
    description: 'Capture',
  };

  afterEach(() => {
    jest.clearAllMocks(); // Clear all mocks after each test
  });

  it('should send the payment ID as path parameter and the rest as capture body', async () => {
    const capture = { id: 'cpt_test' };
    // @ts-expect-error: mockResolvedValue type
    mockCapturesCreate.mockResolvedValue(capture);

    const result = await createCapturePayment(captureParams);

    expect(result).toEqual(capture);
    expect(mockCapturesCreate).toHaveBeenCalledWith({
      paymentId: 'tr_test',
      entityCapture: { amount: captureParams.amount, description: 'Capture' },
    });
  });

  it('should return a CustomError with the Mollie detail when Mollie rejects the capture', async () => {
    const errorMessage = 'SCTM - createCapturePayment - error: Capture not allowed, field: amount';
    // @ts-expect-error: mockRejectedValue type
    mockCapturesCreate.mockRejectedValue(createMollieApiError('Capture not allowed', { field: 'amount' }));

    const result = await createCapturePayment(captureParams);

    expect(result).toBeInstanceOf(CustomError);
    expect((result as CustomError).message).toBe(errorMessage);
    expect(logger.error).toHaveBeenCalledWith(errorMessage, {
      error: { message: 'Capture not allowed', field: 'amount' },
    });
  });

  it('should return a general CustomError when an unknown exception is thrown', async () => {
    // @ts-expect-error: mockRejectedValue type
    mockCapturesCreate.mockRejectedValue(new Error('General error'));

    const result = await createCapturePayment(captureParams);

    expect(result).toBeInstanceOf(CustomError);
    expect((result as CustomError).message).toBe(
      'SCTM - createCapturePayment - Failed to create capture payment with unknown errors',
    );
  });
});

describe('createMollieSession', () => {
  const sessionRequest = {
    amount: { currency: 'EUR', value: '10.00' },
    description: 'Session',
  } as unknown as SessionRequest;

  afterEach(() => {
    jest.clearAllMocks(); // Clear all mocks after each test
  });

  it('should create the session through the Checkout Sessions API', async () => {
    const session = { id: 'sess_test' };
    // @ts-expect-error: mockResolvedValue type
    mockSessionsCreate.mockResolvedValue(session);

    const result = await createMollieSession(sessionRequest);

    expect(result).toEqual(session);
    expect(mockSessionsCreate).toHaveBeenCalledWith({ sessionRequest });
  });

  it('should throw a CustomError with the Mollie detail when Mollie rejects the session', async () => {
    const errorMessage = 'SCTM - createMollieSession - error: The amount is invalid, field: amount';
    // @ts-expect-error: mockRejectedValue type
    mockSessionsCreate.mockRejectedValue(createMollieApiError('The amount is invalid', { field: 'amount' }));

    const error = await createMollieSession(sessionRequest).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CustomError);
    expect((error as CustomError).message).toBe(errorMessage);
    expect(logger.error).toHaveBeenCalledWith(errorMessage, {
      error: { message: 'The amount is invalid', field: 'amount' },
    });
  });

  it('should throw a general error when an unknown exception is thrown', async () => {
    // @ts-expect-error: mockRejectedValue type
    mockSessionsCreate.mockRejectedValue(new Error('General error'));

    const error = await createMollieSession(sessionRequest).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CustomError);
    expect((error as CustomError).message).toBe(
      'SCTM - createMollieSession - Failed to create Mollie session with unknown errors',
    );
  });
});

describe('getMollieSession', () => {
  afterEach(() => {
    jest.clearAllMocks(); // Clear all mocks after each test
  });

  it('should get the session through the Checkout Sessions API', async () => {
    const session = { id: 'sess_test' };
    // @ts-expect-error: mockResolvedValue type
    mockSessionsGet.mockResolvedValue(session);

    const result = await getMollieSession('sess_test');

    expect(result).toEqual(session);
    expect(mockSessionsGet).toHaveBeenCalledWith({ sessionId: 'sess_test' });
  });

  it('should throw a CustomError with the Mollie detail when Mollie returns an API error', async () => {
    const errorMessage = 'SCTM - getMollieSession - error: Too many requests';
    // @ts-expect-error: mockRejectedValue type
    mockSessionsGet.mockRejectedValue(createMollieApiError('Too many requests'));

    const error = await getMollieSession('sess_test').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CustomError);
    expect((error as CustomError).message).toBe(errorMessage);
  });

  it('should throw a general error when an unknown exception is thrown', async () => {
    // @ts-expect-error: mockRejectedValue type
    mockSessionsGet.mockRejectedValue(new Error('General error'));

    const error = await getMollieSession('sess_test').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CustomError);
    expect((error as CustomError).message).toBe(
      'SCTM - getMollieSession - Failed to get Mollie session with unknown errors',
    );
  });
});

describe('updatePaymentWebhookUrl', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should call payments.update with the webhook URL', async () => {
    const payment = { id: 'tr_WDqYK6vllg', webhookUrl: 'https://new.example.com/webhook' };
    (mockPaymentsUpdate as jest.Mock).mockReturnValueOnce(payment);

    const result = await updatePaymentWebhookUrl('tr_WDqYK6vllg', 'https://new.example.com/webhook');

    expect(mockPaymentsUpdate).toHaveBeenCalledTimes(1);
    expect(mockPaymentsUpdate).toHaveBeenCalledWith({
      paymentId: 'tr_WDqYK6vllg',
      requestBody: { webhookUrl: 'https://new.example.com/webhook' },
    });
    expect(result).toStrictEqual(payment);
  });

  it('should throw a CustomError with the Mollie error detail', async () => {
    // @ts-expect-error: mockRejectedValue type
    mockPaymentsUpdate.mockRejectedValueOnce(createMollieApiError('Something wrong happened', { field: 'webhookUrl' }));

    await expect(updatePaymentWebhookUrl('tr_WDqYK6vllg', 'https://new.example.com/webhook')).rejects.toThrow(
      CustomError,
    );
    expect(logger.error).toHaveBeenCalledWith(
      'SCTM - updatePaymentWebhookUrl - error: Something wrong happened, field: webhookUrl',
      { error: { message: 'Something wrong happened', field: 'webhookUrl' } },
    );
  });

  it('should throw a CustomError for unknown errors', async () => {
    // @ts-expect-error: mockRejectedValue type
    mockPaymentsUpdate.mockRejectedValueOnce(new Error('boom'));

    await expect(updatePaymentWebhookUrl('tr_WDqYK6vllg', 'https://new.example.com/webhook')).rejects.toThrow(
      'SCTM - updatePaymentWebhookUrl - Failed to update payment with unknown errors',
    );
  });
});
