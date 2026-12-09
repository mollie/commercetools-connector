import { Router } from 'express';
import { shippingOptions } from '../controllers/express.controller';

const expressRouter: Router = Router();

expressRouter.post('/shipping-options', shippingOptions);

export default expressRouter;
