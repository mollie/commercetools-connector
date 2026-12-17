import { ListPaymentResponse, PaymentLinkResponse } from 'mollie-api-typescript/models';
import { CreatePaymentLinkRequest } from 'mollie-api-typescript/models/operations';
import {
  ClientDefaultError,
  ErrorResponse as MollieApiError,
  ResponseValidationError,
} from 'mollie-api-typescript/models/errors';
import { initMollieClient } from '../client/mollie.client';
import CustomError from '../errors/custom.error';
import { logger } from '../utils/logger.utils';
import { toErrorLog } from '../utils/error.utils';

const UNKNOWN_ERROR_MESSAGE = 'Mollie did not answer as expected.';

const formatDetail = (detail: string, field?: unknown): string =>
  typeof field === 'string' && field ? `${detail} (field: ${field})` : detail;

const parseErrorBody = (body: string): { detail?: unknown; field?: unknown } | undefined => {
  try {
    const parsed: unknown = JSON.parse(body);
    return typeof parsed === 'object' && parsed !== null ? parsed : undefined;
  } catch {
    return undefined;
  }
};

const describeDefaultError = (error: ClientDefaultError): string | undefined => {
  const { detail, field } = parseErrorBody(error.body) ?? {};

  return typeof detail === 'string' && detail ? formatDetail(detail, field) : undefined;
};

const describeMollieError = (error: unknown): string | undefined => {
  if (error instanceof MollieApiError) {
    return formatDetail(error.detail, error.field);
  }

  return error instanceof ClientDefaultError ? describeDefaultError(error) : undefined;
};

const describeUnknownError = (error: unknown): string =>
  error instanceof ResponseValidationError ? error.pretty() : String(error);

const throwAsCustomError = (operation: string, error: unknown): never => {
  const readableMessage = describeMollieError(error);

  if (!readableMessage) {
    logger.error(`SCTM - ${operation} - failed with an unexpected error: ${describeUnknownError(error)}`, {
      error: toErrorLog(error),
    });
    throw new CustomError(400, UNKNOWN_ERROR_MESSAGE);
  }

  logger.error(`SCTM - ${operation} - error: ${readableMessage}`, { error: toErrorLog(error) });

  throw new CustomError(400, readableMessage);
};

const callMollie = async <T>(operation: string, call: () => Promise<T>): Promise<T> => {
  try {
    return await call();
  } catch (error: unknown) {
    return throwAsCustomError(operation, error);
  }
};

export const createMolliePaymentLink = (params: CreatePaymentLinkRequest): Promise<PaymentLinkResponse> =>
  callMollie('createMolliePaymentLink', () => initMollieClient().paymentLinks.create(params));

export const getMolliePaymentLink = (paymentLinkId: string): Promise<PaymentLinkResponse> =>
  callMollie('getMolliePaymentLink', () => initMollieClient().paymentLinks.get({ paymentLinkId }));

export const archiveMolliePaymentLink = async (paymentLinkId: string): Promise<void> => {
  await callMollie('archiveMolliePaymentLink', () =>
    initMollieClient().paymentLinks.update({ paymentLinkId, requestBody: { archived: true } }),
  );
};

export const listMolliePaymentLinkPayments = async (paymentLinkId: string): Promise<ListPaymentResponse[]> => {
  const response = await callMollie('listMolliePaymentLinkPayments', () =>
    initMollieClient().paymentLinks.listPayments({ paymentLinkId }),
  );

  return response.result.embedded.payments ?? [];
};
