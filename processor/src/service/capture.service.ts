import {
  ByProjectKeyRequestBuilder,
  Payment,
  PaymentUpdateAction,
  Transaction,
  TypedMoney,
} from '@commercetools/platform-sdk';
import { createApiRootWithToken } from '../client/create.client';
import CustomError from '../errors/custom.error';
import { CTTransactionState, CTTransactionType } from '../types/commercetools.types';
import { CustomFields } from '../utils/constant.utils';
import { getTransactionCustomTypeKey } from '../utils/config.utils';
import { logger } from '../utils/logger.utils';
import { toErrorLog } from '../utils/error.utils';

export type CaptureResult = {
  paymentId: string;
  molliePaymentId: string;
  amount: TypedMoney;
  state: string;
};

type CtError = {
  statusCode?: number;
  status?: number;
  message?: string;
  body?: { errors?: { code?: string; message?: string }[] };
};

const DEFAULT_DESCRIPTION = 'Captured through the connector capture endpoint';

const statusOf = (error: CtError) => error.statusCode ?? error.status;

const isCharge = (transaction: Transaction) => transaction.type === CTTransactionType.Charge;

const findAuthorization = (payment: Payment, interactionId?: string) =>
  payment.transactions.find(
    (transaction) =>
      transaction.type === CTTransactionType.Authorization &&
      transaction.state === CTTransactionState.Success &&
      (!interactionId || transaction.interactionId === interactionId),
  );

const findSuccessfulCharge = (payment: Payment) =>
  payment.transactions.find((transaction) => isCharge(transaction) && transaction.state === CTTransactionState.Success);

const toAccessError = (error: CtError, paymentId: string): CustomError | undefined => {
  switch (statusOf(error)) {
    case 401:
      return new CustomError(401, 'Invalid or expired token.');
    case 403:
      return new CustomError(403, 'Token is not allowed to update payments. It needs the scope manage_payments.');
    case 404:
      return new CustomError(404, `Payment ${paymentId} not found.`);
    default:
      return undefined;
  }
};

const getPayment = async (apiRoot: ByProjectKeyRequestBuilder, paymentId: string): Promise<Payment> => {
  try {
    const { body } = await apiRoot.payments().withId({ ID: paymentId }).get().execute();
    return body;
  } catch (error: unknown) {
    const accessError = toAccessError(error as CtError, paymentId);
    if (accessError) {
      throw accessError;
    }
    logger.error('SCTM - capturePaymentById - Reading the payment failed', toErrorLog(error));
    throw new CustomError(502, 'Payment could not be read from commercetools.');
  }
};

// Authorization amount includes the surcharge, the Charge amount does not
const toCaptureResult = (payment: Payment, charge: Transaction): CaptureResult => {
  const authorization = findAuthorization(payment, charge.interactionId);

  return {
    paymentId: payment.id,
    molliePaymentId: charge.interactionId as string,
    amount: authorization?.amount ?? charge.amount,
    state: charge.state,
  };
};

const findChargeToCapture = (payment: Payment): Transaction => {
  const charge = payment.transactions.find(
    (transaction) =>
      isCharge(transaction) &&
      (transaction.state === CTTransactionState.Pending || transaction.state === CTTransactionState.Failure) &&
      !!transaction.interactionId &&
      !!findAuthorization(payment, transaction.interactionId),
  );

  if (!charge) {
    throw new CustomError(409, `Payment ${payment.id} is not authorized.`);
  }

  return charge;
};

const buildCaptureActions = (charge: Transaction, description: string): PaymentUpdateAction[] => {
  const fields = {
    [CustomFields.transactions.fields.shouldCapturePayment.name]: true,
    [CustomFields.transactions.fields.capturePaymentDescription.name]: description,
  };

  if (!charge.custom) {
    return [
      {
        action: 'setTransactionCustomType',
        transactionId: charge.id,
        type: { typeId: 'type', key: getTransactionCustomTypeKey() },
        fields,
      },
    ];
  }

  return Object.entries(fields).map(([name, value]) => ({
    action: 'setTransactionCustomField',
    transactionId: charge.id,
    name,
    value,
  }));
};

const isConcurrentModification = (error: CtError) =>
  statusOf(error) === 409 || !!error.body?.errors?.some((item) => item.code === 'ConcurrentModification');

const readCaptureError = (charge?: Transaction): string => {
  const rawErrors = charge?.custom?.fields?.[CustomFields.transactions.fields.capturePaymentErrors.name];
  try {
    return JSON.parse(rawErrors)?.errorMessage ?? rawErrors;
  } catch {
    return rawErrors || 'unknown error';
  }
};

const capture = async (
  apiRoot: ByProjectKeyRequestBuilder,
  paymentId: string,
  description: string,
  retry: boolean,
): Promise<CaptureResult> => {
  const payment = await getPayment(apiRoot, paymentId);

  if (payment.paymentMethodInfo?.paymentInterface?.toLowerCase() !== 'mollie') {
    throw new CustomError(400, `Payment ${payment.id} is not a Mollie payment.`);
  }

  // Idempotent for retries
  const capturedCharge = findSuccessfulCharge(payment);
  if (capturedCharge) {
    logger.info(`SCTM - capturePaymentById - Payment ${paymentId} was already captured`);
    return toCaptureResult(payment, capturedCharge);
  }

  const charge = findChargeToCapture(payment);

  let updatedPayment: Payment;
  try {
    // Triggers the API extension, which captures in Mollie
    const { body } = await apiRoot
      .payments()
      .withId({ ID: payment.id })
      .post({ body: { version: payment.version, actions: buildCaptureActions(charge, description) } })
      .execute();
    updatedPayment = body;
  } catch (error: unknown) {
    const ctError = error as CtError;

    if (retry && isConcurrentModification(ctError)) {
      return capture(apiRoot, paymentId, description, false);
    }

    const accessError = toAccessError(ctError, paymentId);
    if (accessError) {
      throw accessError;
    }

    const message = ctError.body?.errors?.[0]?.message ?? ctError.message ?? 'Capture was rejected.';
    logger.error('SCTM - capturePaymentById - Payment update failed', toErrorLog(error));

    throw new CustomError(statusOf(ctError) === 400 ? 409 : 502, message);
  }

  const updatedCharge = updatedPayment.transactions.find((transaction) => transaction.id === charge.id);
  if (updatedCharge?.state !== CTTransactionState.Success) {
    throw new CustomError(502, `Capture failed in Mollie: ${readCaptureError(updatedCharge)}`);
  }

  logger.info(`SCTM - capturePaymentById - Payment ${paymentId} captured`);

  return toCaptureResult(updatedPayment, updatedCharge);
};

/**
 * Captures the full authorized amount of a Mollie payment with the caller's access token.
 */
export const capturePaymentById = async (
  accessToken: string,
  paymentId: string,
  description?: string,
): Promise<CaptureResult> =>
  capture(createApiRootWithToken(accessToken), paymentId, description || DEFAULT_DESCRIPTION, true);
