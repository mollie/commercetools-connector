import { timingSafeEqual } from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { readConfiguration } from '../utils/config.utils';
import { buildExtensionAuthorizationHeader } from '../utils/extensionAuth.utils';

const isEqualInConstantTime = (actual: string, expected: string): boolean => {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);

  if (actualBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(actualBuffer, expectedBuffer);
};

export const basicAuthMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const { clientId, clientSecret } = readConfiguration().commerceTools;

  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith('Basic ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' });
  }

  if (!isEqualInConstantTime(authHeader, buildExtensionAuthorizationHeader(clientId, clientSecret))) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  next();
};
