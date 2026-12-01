import { Router } from 'express';
import { post } from '../controllers/processor.controller';
import { healthCheck, mollieStatus } from '../controllers/connector.controller';
import { readConfiguration } from '../utils/config.utils';
import { basicAuthMiddleware } from '../middleware/basicAuth.middleware';

const serviceRouter = Router();
const AUTH_MODE = readConfiguration().commerceTools.authMode === '1';

serviceRouter.get('/health-check', healthCheck);

serviceRouter.get('/mollie/status', mollieStatus);

if (AUTH_MODE) {
  serviceRouter.post('/', basicAuthMiddleware, post);
} else {
  serviceRouter.post('/', post);
}

export default serviceRouter;
