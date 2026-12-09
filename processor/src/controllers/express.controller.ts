import { NextFunction, Request, Response } from 'express';
import CustomError from '../errors/custom.error';
import { handleExpressShippingCallback } from '../service/express.service';
import { logger } from '../utils/logger.utils';
import { EXPRESS_LOG_PREFIX } from '../utils/constant.utils';

/**
 * Shipping callback of Mollie Express sessions with dynamic shipping options.
 */
export const shippingOptions = async (request: Request, response: Response, next: NextFunction) => {
  try {
    const result = await handleExpressShippingCallback(request.body, request.query.payment, request.query.ref);

    response.status(result.statusCode).json(result.body);
  } catch (error: any) {
    logger.error(`${EXPRESS_LOG_PREFIX} - Error processing shipping callback`, { error: error?.message });

    next(
      error instanceof CustomError ? error : new CustomError(500, `${EXPRESS_LOG_PREFIX} - Shipping callback failed`),
    );
  }
};
