import { Router } from 'express';
import { getMethods } from '../controllers/application.controller';
import { createMcSessionMiddleware } from '../middleware/session.middleware';
import { failedAuthRateLimiter } from '../middleware/rateLimit.middleware';

const serviceRouter = Router();

serviceRouter.use(failedAuthRateLimiter);
serviceRouter.use(createMcSessionMiddleware());
serviceRouter.get('/methods', getMethods);

export default serviceRouter;
