import { Router } from 'express';
import { post } from '../controllers/processor.controller';
import { healthCheck, mollieStatus } from '../controllers/connector.controller';
import { basicAuthMiddleware } from '../middleware/basicAuth.middleware';

const serviceRouter = Router();

serviceRouter.get('/health-check', healthCheck);

serviceRouter.get('/mollie/status', basicAuthMiddleware, mollieStatus);

serviceRouter.post('/', basicAuthMiddleware, post);

export default serviceRouter;
