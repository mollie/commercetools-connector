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
  updatePaymentWebhookUrl,
} from '../../src/mollie/payment.mollie';
import { Locale, MethodInclude, MollieApiError, PaymentCreateParams } from '@mollie/api-client';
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
    },
  })),
  initMollieClientForApplePaySession: jest.fn(() => ({
    applePay: {
      requestPaymentSession: mockRequestPaymentSession,
    },
  })),
}));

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
    expect(mockPaymentsCreate).toHaveBeenCalledWith(paymentParams);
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
      throw new MollieApiError('Bad request', { statusCode: 400, field: 'Test' });
    });

    try {
      await createMolliePayment(paymentParams);
    } catch (error: any) {
      expect(error.message).toBe(`SCTM - createMolliePayment - error: Bad request, field: Test`);
      expect(error.statusCode).toBe(400);
      expect(mockPaymentsCreate).toHaveBeenCalledTimes(1);
      expect(mockPaymentsCreate).toHaveBeenCalledWith(paymentParams);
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
      expect(mockPaymentsCreate).toHaveBeenCalledWith(paymentParams);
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
        json: () => Promise.resolve({ data: [] }),
        headers: new Headers(),
        ok: true,
        redirected: false,
        status: 201,
        statusText: 'OK',
        url: '',
      }),
    );

    await createPaymentWithCustomMethod(paymentParams);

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
  const options = { locale: Locale.en_US, include: MethodInclude.pricing };
  const methodsEndpoint = 'https://api.mollie.com/v2/methods/all?locale=en_US&include=pricing';
  const unknownErrorMessage = 'SCTM - getAllPaymentMethods - Failed to get all payment methods with unknown errors';
  const mollieMethodsResponse = { count: 1, _embedded: { methods: [{ resource: 'method', id: 'ideal' }] } };

  const mockMollieResponse = (status: number, body: unknown, statusText = '') =>
    (fetch as unknown as jest.Mock).mockImplementation(async () =>
      Promise.resolve({
        json: () => Promise.resolve(body),
        ok: status >= 200 && status < 300,
        status,
        statusText,
      }),
    );

  afterEach(() => {
    jest.clearAllMocks(); // Clear all mocks after each test
  });

  it('should return the Mollie response and send the connector version as User-Agent', async () => {
    mockMollieResponse(200, mollieMethodsResponse);

    const result = await getAllPaymentMethods(options);

    expect(result).toEqual(mollieMethodsResponse);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(methodsEndpoint, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getApiKey()}`,
        'User-Agent': USER_AGENT,
      },
      signal: expect.any(AbortSignal),
    });
  });

  it('should read the API key per request', async () => {
    const originalEnv = process.env;
    process.env = { ...originalEnv, MOLLIE_API_TEST_KEY: 'test_rotated_key', MOLLIE_API_LIVE_KEY: 'live_rotated_key' };
    mockMollieResponse(200, mollieMethodsResponse);

    try {
      const expectedAuthorization = `Bearer ${getApiKey()}`;

      await getAllPaymentMethods(options);

      expect(fetch).toHaveBeenCalledWith(
        methodsEndpoint,
        expect.objectContaining({ headers: expect.objectContaining({ Authorization: expectedAuthorization }) }),
      );
    } finally {
      process.env = originalEnv;
    }
  });

  it('should throw a CustomError with the Mollie detail when Mollie returns an error status', async () => {
    const mollieError = {
      status: 401,
      title: 'Unauthorized Request',
      detail: 'Missing authentication, or failed to authenticate',
      _links: { documentation: { href: 'https://docs.mollie.com/overview/authentication', type: 'text/html' } },
    };
    const errorMessage = `SCTM - getAllPaymentMethods - error: ${mollieError.detail}`;
    mockMollieResponse(401, mollieError);

    const error = await getAllPaymentMethods(options).catch((e: unknown) => e);

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(errorMessage, { status: 401, title: 'Unauthorized Request' });
    expect(JSON.stringify((logger.error as jest.Mock).mock.calls)).not.toContain('docs.mollie.com');
    expect(error).toBeInstanceOf(CustomError);
    expect((error as CustomError).statusCode).toBe(400);
    expect((error as CustomError).message).toBe(errorMessage);
  });

  it('should fall back to the HTTP status text when the Mollie error has no detail', async () => {
    const errorMessage = 'SCTM - getAllPaymentMethods - error: Unauthorized';
    mockMollieResponse(401, { status: 401, title: 'Unauthorized Request' }, 'Unauthorized');

    const error = await getAllPaymentMethods(options).catch((e: unknown) => e);

    expect(logger.error).toHaveBeenCalledWith(errorMessage, { status: 401, title: 'Unauthorized Request' });
    expect(error).toBeInstanceOf(CustomError);
    expect((error as CustomError).message).toBe(errorMessage);
  });

  it('should throw a general error when the request fails on the network', async () => {
    const networkError = new Error('getaddrinfo ENOTFOUND api.mollie.com');
    (fetch as unknown as jest.Mock).mockImplementation(async () => {
      throw networkError;
    });

    const error = await getAllPaymentMethods(options).catch((e: unknown) => e);

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(unknownErrorMessage, { error: { message: networkError.message } });
    expect(error).toBeInstanceOf(CustomError);
    expect((error as CustomError).statusCode).toBe(400);
    expect((error as CustomError).message).toBe(unknownErrorMessage);
  });

  it('should throw a general error when Mollie returns a non-JSON error body', async () => {
    (fetch as unknown as jest.Mock).mockImplementation(async () =>
      Promise.resolve({
        json: () => Promise.reject(new SyntaxError('Unexpected token < in JSON at position 0')),
        ok: false,
        status: 502,
      }),
    );

    const error = await getAllPaymentMethods(options).catch((e: unknown) => e);

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(unknownErrorMessage, expect.objectContaining({ status: 502 }));
    expect(error).toBeInstanceOf(CustomError);
    expect((error as CustomError).statusCode).toBe(400);
    expect((error as CustomError).message).toBe(unknownErrorMessage);
  });

  it('should abort the request after the Mollie request timeout and throw a general error', async () => {
    const timeoutSpy = jest.spyOn(AbortSignal, 'timeout');

    (fetch as unknown as jest.Mock).mockImplementation(async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    });

    try {
      const error = await getAllPaymentMethods(options).catch((e: unknown) => e);

      expect(timeoutSpy).toHaveBeenCalledWith(MOLLIE_REQUEST_TIMEOUT_MS);
      expect(fetch).toHaveBeenCalledWith(
        methodsEndpoint,
        expect.objectContaining({ signal: timeoutSpy.mock.results[0].value }),
      );
      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(error).toBeInstanceOf(CustomError);
      expect((error as CustomError).message).toBe(unknownErrorMessage);
    } finally {
      timeoutSpy.mockRestore();
    }
  });
});

describe('getPaymentById', () => {
  afterEach(() => {
    jest.clearAllMocks(); // Clear all mocks after each test
  });

  it('should call payments.get with the correct parameters', async () => {
    const paymentId = 'tr_test';
    const extraParams = { embed: ['refunds', 'chargebacks'] };

    await getPaymentById(paymentId);

    expect(mockPaymentsGet).toHaveBeenCalledTimes(1);
    expect(mockPaymentsGet).toHaveBeenCalledWith(paymentId, extraParams);
  });
});

describe('listPaymentMethods', () => {
  it('should return the correct list of payment methods', async () => {
    const mockOption = {
      amount: {
        value: '10.00',
        currency: 'EUR',
      },
      resource: 'payments',
    };

    await listPaymentMethods(mockOption);

    expect(mockPaymentsList).toHaveBeenCalledTimes(1);
    expect(mockPaymentsList).toHaveBeenCalledWith(mockOption);
  });

  it('should throw MollieApiError', async () => {
    const mockOption = {
      amount: {
        value: '10.00',
        currency: 'EUR',
      },
      resource: 'payments',
    };

    mockPaymentsList.mockImplementation(() => {
      throw new MollieApiError('Bad request', { statusCode: 400, field: 'Test' });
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
    const mockOption = {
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
    expect(mockPaymentCancel).toHaveBeenCalledWith('tr_WDqYK6vllg');
  });

  it('should be able to return a proper error message when error is an instance of MollieApiError occurred', async () => {
    const errorMessage = 'Something wrong happened';
    const mollieApiError = new MollieApiError(errorMessage, { field: 'paymentId' });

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

  it('should be able to return a proper error message when error is not an instance of MollieApiError occurred', async () => {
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

  // TODO: Relate to Mollie Client issue
  it('should not throw any error or terminate the process if the Mollie API returns an unexpected error with specific message', async () => {
    const unexpectedError = new Error('Received unexpected response from the server with resource undefined');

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
      domain: 'pay.mywebshop.com',
      validationUrl: 'https://apple-pay-gateway-cert.apple.com/paymentservices/paymentSession',
    });
  });

  it('should be able to return a proper error message when error which is an instance of MollieApiError occurred', async () => {
    const errorMessage = 'Something wrong happened';
    const mollieApiError = new MollieApiError(errorMessage, { field: 'validationUrl' });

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

  it('should be able to return a proper error message when error which is not an instance of MollieApiError occurred', async () => {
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
    expect(mockPaymentReleaseAuthorization).toHaveBeenCalledWith(molliePaymentId);
    expect(fetch).not.toHaveBeenCalled();
    expect(logger.debug).toHaveBeenCalledWith(
      `SCTM - releaseAuthorizationPayment - Authorization payment released successfully for payment ${molliePaymentId}`,
    );
  });

  it('should throw a CustomError with the Mollie message when Mollie rejects the release', async () => {
    const mollieMessage = 'The pre-authorized payment has already been reversed';
    const errorMessage = `SCTM - releaseAuthorizationPayment - error: ${mollieMessage}`;

    (mockPaymentReleaseAuthorization as jest.Mock).mockImplementation(async () => {
      throw new MollieApiError(mollieMessage, { field: '', statusCode: 400 });
    });

    const error = await releaseAuthorizationPayment(molliePaymentId).catch((e: unknown) => e);

    expect(mockPaymentReleaseAuthorization).toHaveBeenCalledWith(molliePaymentId);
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

    expect(mockPaymentReleaseAuthorization).toHaveBeenCalledWith(molliePaymentId);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(errorMessage, { error: { message: generalError.message } });
    expect(error).toBeInstanceOf(CustomError);
    expect((error as CustomError).statusCode).toBe(400);
    expect((error as CustomError).message).toBe(errorMessage);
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
    expect(mockPaymentsUpdate).toHaveBeenCalledWith('tr_WDqYK6vllg', { webhookUrl: 'https://new.example.com/webhook' });
    expect(result).toStrictEqual(payment);
  });

  it('should throw a CustomError with the Mollie error detail', async () => {
    const mollieApiError = new MollieApiError('Something wrong happened', { field: 'webhookUrl' });
    (mockPaymentsUpdate as jest.Mock).mockImplementationOnce(() => {
      throw mollieApiError;
    });

    await expect(updatePaymentWebhookUrl('tr_WDqYK6vllg', 'https://new.example.com/webhook')).rejects.toThrow(
      CustomError,
    );
    expect(logger.error).toHaveBeenCalledWith(
      'SCTM - updatePaymentWebhookUrl - error: Something wrong happened, field: webhookUrl',
      { error: { message: 'Something wrong happened', field: 'webhookUrl' } },
    );
  });

  it('should throw a CustomError for unknown errors', async () => {
    (mockPaymentsUpdate as jest.Mock).mockImplementationOnce(() => {
      throw new Error('boom');
    });

    await expect(updatePaymentWebhookUrl('tr_WDqYK6vllg', 'https://new.example.com/webhook')).rejects.toThrow(
      'SCTM - updatePaymentWebhookUrl - Failed to update payment with unknown errors',
    );
  });
});
