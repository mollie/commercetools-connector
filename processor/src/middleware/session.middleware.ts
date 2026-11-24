import { NextFunction, Request, Response } from 'express';
import { createSessionAuthVerifier } from '@commercetools-backend/express';
import CustomError from '../errors/custom.error';
import { getPaymentExtensionUrl } from '../commercetools/extensions.commercetools';
import { readConfiguration } from '../utils/config.utils';
import { logger } from '../utils/logger.utils';

type SessionVerifier = (req: Request) => Promise<void>;

const createVerifierFromExtension = async (): Promise<SessionVerifier> =>
  createSessionAuthVerifier<Request>({
    audience: new URL(await getPaymentExtensionUrl()).origin,
    issuer: readConfiguration().commerceTools.sessionIssuer,
  });

const rejectAsUnauthorized = (error: Error): never => {
  logger.warn('Merchant Center session validation failed', { reason: error.message });
  throw new CustomError(401, 'Unauthorized');
};

export const createMcSessionMiddleware = () => {
  let verifier: Promise<SessionVerifier> | undefined;

  const getVerifier = () => {
    verifier ??= createVerifierFromExtension().catch((error: Error) => {
      verifier = undefined;
      logger.error('Merchant Center session verifier setup failed', { reason: error.message });
      throw error;
    });
    return verifier;
  };

  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const verifySession = await getVerifier();
      await verifySession(req).catch(rejectAsUnauthorized);
      next();
    } catch (error) {
      next(error);
    }
  };
};
