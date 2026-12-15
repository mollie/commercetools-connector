import { Router } from 'express';
import { getMethods } from '../controllers/application.controller';
import { createMcSessionMiddleware } from '../middleware/session.middleware';

const serviceRouter = Router();

serviceRouter.use(createMcSessionMiddleware());
serviceRouter.get('/methods', getMethods);

export default serviceRouter;
