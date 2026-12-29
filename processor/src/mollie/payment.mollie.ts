import { CaptureResponse, SessionRequest, SessionResponse } from 'mollie-api-typescript/models';
import { ClientDefaultError, ErrorResponse as MollieApiError } from 'mollie-api-typescript/models/errors';
import { initMollieClient, initMollieClientForApplePaySession } from '../client/mollie.client';
import CustomError from '../errors/custom.error';
import { logger } from '../utils/logger.utils';
import { toErrorLog } from '../utils/error.utils';
import {
  AllMethodsListParams,
  ApplePaySessionRequest,
  CreateCaptureParameters,
  CustomPayment,
  MethodsListParams,
  MollieMethod,
  MollieMethodList,
  MolliePayment,
  PaymentCreateParams,
} from '../types/mollie.types';
import { getApiKey } from '../utils/config.utils';
import { MOLLIE_REQUEST_TIMEOUT_MS, MOLLIE_USER_AGENT } from '../utils/constant.utils';

const getMollieHeaders = () => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${getApiKey()}`,
  'User-Agent': MOLLIE_USER_AGENT,
});

/**
 * Creates a Mollie payment using the provided payment parameters.
 *
 * @param {PaymentCreateParams} paymentParams - The parameters for creating the payment.
 * @return {Promise<MolliePayment>} A promise that resolves to the created Payment object.
 */
export const createMolliePayment = async (paymentParams: PaymentCreateParams): Promise<MolliePayment> => {
  try {
    const { include, ...paymentRequest } = paymentParams;

    return await initMollieClient().payments.create({ include, paymentRequest });
  } catch (error: unknown) {
    let errorMessage;

    if (error instanceof MollieApiError) {
      errorMessage = `SCTM - createMolliePayment - error: ${error.detail}, field: ${error.field}`;
    } else {
      errorMessage = `SCTM - createMolliePayment - Failed to create payment with unknown errors`;
    }

    logger.error(errorMessage, {
      error: toErrorLog(error),
    });

    throw new CustomError(400, errorMessage);
  }
};

/**
 * Retrieves a Mollie payment by its ID.
 *
 * @param {string} paymentId - The ID of the payment to retrieve.
 * @return {Promise<MolliePayment>} A promise that resolves to the retrieved Payment object.
 */
export const getPaymentById = async (paymentId: string): Promise<MolliePayment> => {
  return await initMollieClient().payments.get({ paymentId });
};

/**
 * Sets the webhook URL of an existing Mollie payment.
 *
 * @param {string} paymentId - The ID of the Mollie payment.
 * @param {string} webhookUrl - The webhook URL Mollie calls for status changes of this payment.
 * @return {Promise<MolliePayment>} A promise that resolves to the updated Payment object.
 */
export const updatePaymentWebhookUrl = async (paymentId: string, webhookUrl: string): Promise<MolliePayment> => {
  try {
    return await initMollieClient().payments.update({ paymentId, requestBody: { webhookUrl } });
  } catch (error: unknown) {
    let errorMessage;

    if (error instanceof MollieApiError) {
      errorMessage = `SCTM - updatePaymentWebhookUrl - error: ${error.detail}, field: ${error.field}`;
    } else {
      errorMessage = `SCTM - updatePaymentWebhookUrl - Failed to update payment with unknown errors`;
    }

    logger.error(errorMessage, {
      error: toErrorLog(error),
    });

    throw new CustomError(400, errorMessage);
  }
};

/**
 * Retrieves a list of payment methods using the provided options.
 *
 * @param {MethodsListParams} options - The parameters for listing payment methods.
 * @return {Promise<MollieMethod[]>} A promise that resolves to the list of payment methods.
 */
export const listPaymentMethods = async (options: MethodsListParams): Promise<MollieMethod[]> => {
  try {
    const response = await initMollieClient().methods.list(options);

    return response.embedded.methods;
  } catch (error: unknown) {
    let errorMessage;
    if (error instanceof MollieApiError) {
      errorMessage = `SCTM - listPaymentMethods - error: ${error.detail}, field: ${error.field}`;
    } else {
      errorMessage = `SCTM - listPaymentMethods - Failed to list payments with unknown errors`;
    }

    logger.error(errorMessage, {
      error: toErrorLog(error),
    });

    throw new CustomError(400, errorMessage);
  }
};

// Mollie answered a cancel with 202 and an empty body in the past, which is a success
const isAcceptedWithoutBody = (error: unknown): boolean => {
  return error instanceof ClientDefaultError && error.statusCode === 202;
};

export const cancelPayment = async (paymentId: string): Promise<void> => {
  try {
    await initMollieClient().payments.cancel({ paymentId });
  } catch (error: unknown) {
    if (isAcceptedWithoutBody(error)) {
      return;
    }

    let errorMessage;
    if (error instanceof MollieApiError) {
      errorMessage = `SCTM - cancelPayment - error: ${error.detail}, field: ${error.field}`;
    } else {
      errorMessage = `SCTM - cancelPayment - Failed to cancel payments with unknown errors`;
    }

    logger.error(errorMessage, {
      error: toErrorLog(error),
    });

    throw new CustomError(400, errorMessage);
  }
};

/**
 * Creates a payment with a method that mollie-api-typescript does not list yet, by calling the Mollie API directly.
 */
export const createPaymentWithCustomMethod = async (paymentParams: PaymentCreateParams): Promise<CustomPayment> => {
  let errorMessage;

  try {
    const response = await fetch('https://api.mollie.com/v2/payments', {
      method: 'POST',
      headers: getMollieHeaders(),
      body: JSON.stringify(paymentParams),
      signal: AbortSignal.timeout(MOLLIE_REQUEST_TIMEOUT_MS),
    });

    const data = await response.json();

    if (response.status !== 201) {
      if (response.status === 422 || response.status === 503) {
        errorMessage = `SCTM - createPaymentWithCustomMethod - error: ${data?.detail}, field: ${data?.field}`;
      } else {
        errorMessage = 'SCTM - createPaymentWithCustomMethod - Failed to create a payment with unknown errors';
      }

      logger.error(errorMessage, {
        status: data?.status,
        title: data?.title,
        field: data?.field,
      });

      throw new CustomError(400, errorMessage);
    }

    return {
      id: data.id,
      createdAt: data.createdAt,
      method: data.method,
      links: data._links,
    };
  } catch (error: unknown) {
    if (!errorMessage) {
      errorMessage = 'SCTM - createPaymentWithCustomMethod - Failed to create a payment with unknown errors';
      logger.error(errorMessage, {
        error: toErrorLog(error),
      });
    }

    throw new CustomError(400, errorMessage);
  }
};

export const getAllPaymentMethods = async (options: AllMethodsListParams): Promise<MollieMethodList> => {
  try {
    const { count, embedded } = await initMollieClient().methods.all(options);

    return { count, _embedded: { methods: embedded.methods } };
  } catch (error: unknown) {
    let errorMessage;
    if (error instanceof MollieApiError) {
      errorMessage = `SCTM - getAllPaymentMethods - error: ${error.detail}`;
    } else {
      errorMessage = 'SCTM - getAllPaymentMethods - Failed to get all payment methods with unknown errors';
    }

    logger.error(errorMessage, {
      error: toErrorLog(error),
    });

    throw new CustomError(400, errorMessage);
  }
};

export const getApplePaySession = async (options: ApplePaySessionRequest) => {
  try {
    return await initMollieClientForApplePaySession().wallets.requestApplePaySession({ requestBody: options });
  } catch (error: unknown) {
    let errorMessage;
    if (error instanceof MollieApiError) {
      errorMessage = `SCTM - getApplePaySession - error: ${error.detail}, field: ${error.field}`;
    } else {
      errorMessage = `SCTM - getApplePaySession - Failed to get ApplePay session with unknown errors`;
    }

    logger.error(errorMessage, {
      error: toErrorLog(error),
    });
    throw new CustomError(400, errorMessage);
  }
};

export const createCapturePayment = async ({
  paymentId,
  ...entityCapture
}: CreateCaptureParameters): Promise<CaptureResponse | CustomError> => {
  try {
    return await initMollieClient().captures.create({ paymentId, entityCapture });
  } catch (error: unknown) {
    let errorMessage;
    if (error instanceof MollieApiError) {
      errorMessage = `SCTM - createCapturePayment - error: ${error.detail}, field: ${error.field}`;
    } else {
      errorMessage = `SCTM - createCapturePayment - Failed to create capture payment with unknown errors`;
    }

    logger.error(errorMessage, {
      error: toErrorLog(error),
    });
    return new CustomError(400, errorMessage);
  }
};

export const releaseAuthorizationPayment = async (molliePaymentId: string): Promise<void> => {
  try {
    await initMollieClient().payments.releaseAuthorization({ paymentId: molliePaymentId });

    logger.debug(
      `SCTM - releaseAuthorizationPayment - Authorization payment released successfully for payment ${molliePaymentId}`,
    );
  } catch (error: unknown) {
    let errorMessage;

    if (error instanceof MollieApiError) {
      errorMessage = `SCTM - releaseAuthorizationPayment - error: ${error.detail}`;
    } else {
      errorMessage = `SCTM - releaseAuthorizationPayment - Failed to release authorization payment with unknown errors`;
    }

    logger.error(errorMessage, {
      error: toErrorLog(error),
    });
    throw new CustomError(400, errorMessage);
  }
};

export const createMollieSession = async (sessionRequest: SessionRequest): Promise<SessionResponse> => {
  try {
    return await initMollieClient().checkoutSessions.create({ sessionRequest });
  } catch (error: unknown) {
    let errorMessage;
    if (error instanceof MollieApiError) {
      errorMessage = `SCTM - createMollieSession - error: ${error.detail}, field: ${error.field}`;
    } else {
      errorMessage = `SCTM - createMollieSession - Failed to create Mollie session with unknown errors`;
    }

    logger.error(errorMessage, {
      error: toErrorLog(error),
    });
    throw new CustomError(400, errorMessage);
  }
};

export const getMollieSession = async (sessionId: string): Promise<SessionResponse> => {
  try {
    return await initMollieClient().checkoutSessions.get({ sessionId });
  } catch (error: unknown) {
    let errorMessage;
    if (error instanceof MollieApiError) {
      errorMessage = `SCTM - getMollieSession - error: ${error.detail}`;
    } else {
      errorMessage = `SCTM - getMollieSession - Failed to get Mollie session with unknown errors`;
    }

    logger.error(errorMessage, {
      error: toErrorLog(error),
    });
    throw new CustomError(400, errorMessage);
  }
};
