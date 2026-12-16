import { Request, Response } from 'express';
import { apiError } from '../api/error.api';
import { formatErrorResponse } from '../errors/mollie.error';
import { getAllPaymentMethods } from '../mollie/payment.mollie';
import { Locale } from 'mollie-api-typescript/models';
import { logger } from '../utils/logger.utils';
import { toErrorLog } from '../utils/error.utils';

export const getMethods = async (request: Request, response: Response) => {
  try {
    logger.debug('getMethods - Prepare payment methods for the custom application.');
    const data = await getAllPaymentMethods({
      locale: Locale.EnUS,
      include: 'pricing',
    });

    return response.status(200).json(data);
  } catch (error) {
    logger.error(
      `getMethods - Unexpected error occurred when preparing payment methods for the custom application`,
      toErrorLog(error),
    );
    return apiError(response, formatErrorResponse(error).errors);
  }
};
