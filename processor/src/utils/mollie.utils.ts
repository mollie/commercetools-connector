import { CentPrecisionMoney } from '@commercetools/platform-sdk';
import { CTMoney, CTTransactionState } from '../types/commercetools.types';
import { PaymentResponseStatus, RefundResponseStatus } from 'mollie-api-typescript/models';
import { DEFAULT_DUE_DATE, DUE_DATE_PATTERN } from './constant.utils';
import { logger } from './logger.utils';
import CustomError from '../errors/custom.error';
import { Amount } from '../types/mollie.types';

export const convertCTToMollieAmountValue = (ctValue: number, fractionDigits = 2): string => {
  const divider = Math.pow(10, fractionDigits);
  return (ctValue / divider).toFixed(fractionDigits);
};

export const makeMollieAmount = (
  { centAmount, fractionDigits, currencyCode }: CentPrecisionMoney,
  surchargeAmountInCent: number = 0,
): Amount => {
  return {
    value: convertCTToMollieAmountValue(centAmount + surchargeAmountInCent, fractionDigits),
    currency: currencyCode,
  };
};

export const makeCTMoney = (mollieAmount: Amount): CTMoney => {
  // Get the fraction digits (aka number of decimal places)
  const fractionDigits = mollieAmount.value.split('.')[1]?.length ?? 0;
  const convertedMollieAmountValue = parseFloat(mollieAmount.value) * Math.pow(10, fractionDigits);
  return {
    type: 'centPrecision',
    currencyCode: mollieAmount.currency,
    // If the value is negative, round down, else round up
    centAmount: Math.round(convertedMollieAmountValue),
    fractionDigits,
  };
};

export const isPayment = (resourceId: string): boolean => {
  return resourceId?.startsWith('tr_');
};

const PAYMENT_LINK_ID_PATTERN = /^pl_[A-Za-z0-9]+$/;

export const isPaymentLink = (resourceId: string): boolean => PAYMENT_LINK_ID_PATTERN.test(resourceId ?? '');

export const shouldPaymentStatusUpdate = (
  molliePaymentStatus: PaymentResponseStatus,
  ctTransactionState: CTTransactionState,
): boolean => {
  let shouldUpdate: boolean;

  switch (molliePaymentStatus) {
    // Success statuses
    case PaymentResponseStatus.Paid:
    case PaymentResponseStatus.Authorized:
      shouldUpdate = ctTransactionState !== CTTransactionState.Success;
      break;

    // Failure statuses
    case PaymentResponseStatus.Canceled:
    case PaymentResponseStatus.Failed:
    case PaymentResponseStatus.Expired:
      shouldUpdate = ctTransactionState !== CTTransactionState.Failure;
      break;

    default:
      shouldUpdate = false;
      break;
  }
  return shouldUpdate;
};

/**
 * Returns true if mollie refund status has changed and the CT Transaction should be updated
 * @param mollieRefundStatus
 * @param ctTransactionStatus
 */
export const shouldRefundStatusUpdate = (
  mollieRefundStatus: RefundResponseStatus,
  ctTransactionStatus: CTTransactionState,
): boolean => {
  let shouldUpdate: boolean;

  switch (mollieRefundStatus) {
    case RefundResponseStatus.Queued:
    case RefundResponseStatus.Pending:
    case RefundResponseStatus.Processing:
      shouldUpdate = ctTransactionStatus !== CTTransactionState.Pending;
      break;

    case RefundResponseStatus.Refunded:
      shouldUpdate = ctTransactionStatus !== CTTransactionState.Success;
      break;

    case RefundResponseStatus.Failed:
      shouldUpdate = ctTransactionStatus !== CTTransactionState.Failure;
      break;

    default:
      shouldUpdate = false;
      break;
  }
  return shouldUpdate;
};

export const calculateDueDate = (input?: string): string => {
  if (!input) {
    input = DEFAULT_DUE_DATE + 'd';
  }

  const match = DUE_DATE_PATTERN.exec(input);

  if (match) {
    const days = parseInt(match[1]);
    if (!isNaN(days)) {
      const today = new Date();
      const futureDate = new Date(today.getTime() + days * 24 * 60 * 60 * 1000);

      return futureDate.toISOString().split('T')[0];
    }
  }

  const errorMessage = `SCTM - calculateDueDate - Failed to calculate the due date, input: ${input}`;

  logger.error(errorMessage);

  throw new CustomError(400, errorMessage);
};
