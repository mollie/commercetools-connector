import * as dotenv from 'dotenv';
dotenv.config();

import { createApp } from './app';
import { logger } from './utils/logger.utils';
import { readConfiguration } from './utils/config.utils';

// Read env variables
const configuration = readConfiguration();

if (configuration.commerceTools.authMode === '0') {
  logger.warn('AUTHENTICATION_MODE is deprecated and ignored. Authentication is always on.');
}

const PORT = 8080;

const app = createApp();

// Listen the application
const server = app.listen(PORT, () => {
  logger.info(`⚡️ Service application listening on port ${PORT}`);
});

export default server;
