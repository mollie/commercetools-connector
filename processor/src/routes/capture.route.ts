import { Router } from 'express';
import { capturePayment } from '../controllers/capture.controller';
import { requireBearerToken } from '../middleware/bearerToken.middleware';

const captureRouter = Router();

captureRouter.post('/:paymentId/capture', requireBearerToken, capturePayment);

export default captureRouter;
