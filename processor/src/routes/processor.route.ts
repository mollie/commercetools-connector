import { Router } from 'express';
import { post } from '../controllers/processor.controller';
import { healthCheck, mollieStatus } from '../controllers/connector.controller';
import { basicAuthMiddleware } from '../middleware/basicAuth.middleware';
import { failedAuthRateLimiter } from '../middleware/rateLimit.middleware';

const serviceRouter = Router();

serviceRouter.get('/health-check', healthCheck);

serviceRouter.get('/mollie/status', failedAuthRateLimiter, basicAuthMiddleware, mollieStatus);

serviceRouter.post('/', failedAuthRateLimiter, basicAuthMiddleware, post);

export default serviceRouter;
