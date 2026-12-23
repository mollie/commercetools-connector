import express, { Express } from 'express';
import bodyParser from 'body-parser';

import ProcessorRoutes from './routes/processor.route';
import WebhookRoutes from './routes/webhook.route';
import ApplicationRoutes from './routes/application.route';
import CaptureRoutes from './routes/capture.route';
import { errorMiddleware } from './middleware/error.middleware';

export const createApp = (): Express => {
  const app: Express = express();
  app.disable('x-powered-by');

  app.use(bodyParser.json());
  app.use(bodyParser.urlencoded({ extended: true }));

  app.use('/processor', ProcessorRoutes);
  app.use('/webhook', WebhookRoutes);
  app.use('/application', ApplicationRoutes);
  app.use('/payments', CaptureRoutes);

  app.use(errorMiddleware);

  return app;
};
