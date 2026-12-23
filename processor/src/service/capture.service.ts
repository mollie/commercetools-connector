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

const DEFAULT_DESCRIPTION = 'Captured through the connector capture endpoint';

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

const toCustomError = (error: any) => new CustomError(error.statusCode > 399 ? error.statusCode : 502, error.message);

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
  const payment = await apiRoot
    .payments()
    .withId({ ID: paymentId })
    .get()
    .execute()
    .then(({ body }) => body)
    .catch((error) => {
      throw toCustomError(error);
    });

  if (payment.paymentMethodInfo?.paymentInterface?.toLowerCase() !== 'mollie') {
    throw new CustomError(400, `Payment ${payment.id} is not a Mollie payment.`);
  }

  const capturedCharge = findSuccessfulCharge(payment);

  if (capturedCharge) {
    logger.info(`SCTM - capturePaymentById - Payment ${paymentId} was already captured`);
    return toCaptureResult(payment, capturedCharge);
  }

  const charge = findChargeToCapture(payment);
  let updatedPayment: Payment;

  try {
    const { body } = await apiRoot
      .payments()
      .withId({ ID: payment.id })
      .post({ body: { version: payment.version, actions: buildCaptureActions(charge, description) } })
      .execute();
    updatedPayment = body;
  } catch (error: any) {
    if (retry && error.statusCode === 409) {
      return capture(apiRoot, paymentId, description, false);
    }

    logger.error('SCTM - capturePaymentById - Payment update failed', toErrorLog(error));

    throw error.statusCode === 400 ? new CustomError(409, error.message) : toCustomError(error);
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
