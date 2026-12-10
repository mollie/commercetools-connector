import CustomError from '../errors/custom.error';
import { handlePaymentWebhook } from '../service/payment.service';
import { handlePaymentLinkWebhook } from '../service/paymentLink.service';
import { Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger.utils';
import { toErrorLog } from '../utils/error.utils';
import { isPayment, isPaymentLink } from '../utils/mollie.utils';
import { WebhookRequest } from '../types/commercetools.types';

/**
 * Exposed event POST endpoint.
 * Receives the Pub/Sub message and works with it
 *
 * @param {Request} request The express request
 * @param {Response} response The express response
 * @param {NextFunction} next
 * @returns
 */
export const post = async (request: Request, response: Response, next: NextFunction) => {
  try {
    const { id } = request.body as unknown as WebhookRequest;

    if (isPaymentLink(id)) {
      const { ctPaymentId } = request.query;
      await handlePaymentLinkWebhook(id, typeof ctPaymentId === 'string' ? ctPaymentId : undefined);
      response.status(200).send();

      logger.info(`Webhook with id ${id} is handled successfully.`);

      return;
    }

    if (!isPayment(id)) {
      logger.warn(`Webhook with id ${id} is not a payment event.`);

      response.status(200).send();

      return;
    }

    const result = await handlePaymentWebhook(id);

    if (result) {
      response.status(200).send();

      logger.info(`Webhook with id ${id} is handled successfully.`);
    } else {
      response.status(400).send();

      logger.warn(`Webhook with id ${id} is handled unsuccessfully, retry will be take place automatically.`);
    }
  } catch (error: any) {
    logger.error(`Error processing webhook event`, toErrorLog(error));

    next(new CustomError(400, error.message));
  }
};
