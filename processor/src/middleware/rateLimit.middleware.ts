import { rateLimit } from 'express-rate-limit';
import { hasValidExtensionAuthorization } from './basicAuth.middleware';

const FAILED_AUTH_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_AUTH_PER_WINDOW = 20;

export const failedAuthRateLimiter = rateLimit({
  windowMs: FAILED_AUTH_WINDOW_MS,
  limit: MAX_FAILED_AUTH_PER_WINDOW,
  skip: hasValidExtensionAuthorization,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode !== 401,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many failed authorization attempts' },
  validate: { xForwardedForHeader: false },
});
