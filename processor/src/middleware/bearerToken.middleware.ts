import { NextFunction, Request, Response } from 'express';
import CustomError from '../errors/custom.error';

export const requireBearerToken = (req: Request, res: Response, next: NextFunction): void => {
  const [scheme, token, ...rest] = (req.headers.authorization ?? '').trim().split(/\s+/);

  if (scheme.toLowerCase() !== 'bearer' || !token || rest.length > 0) {
    return next(new CustomError(401, 'Missing or invalid Authorization header. Send a commercetools Bearer token.'));
  }

  res.locals.accessToken = token;
  next();
};
