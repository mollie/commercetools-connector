import { NextFunction, Request, Response } from 'express';
import { capturePaymentById } from '../service/capture.service';

export const capturePayment = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const description = typeof req.body?.description === 'string' ? req.body.description : undefined;
    const result = await capturePaymentById(res.locals.accessToken, req.params.paymentId, description);

    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};
