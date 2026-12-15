import { initMollieClient } from '../client/mollie.client';
import { ProfileResponse } from 'mollie-api-typescript/models';
import { ErrorResponse as MollieApiError } from 'mollie-api-typescript/models/errors';
import { logger } from '../utils/logger.utils';
import { toErrorLog } from '../utils/error.utils';
import CustomError from '../errors/custom.error';

export const getProfile = async (): Promise<ProfileResponse> => {
  try {
    return await initMollieClient().profiles.getCurrent();
  } catch (error) {
    let errorMessage;
    if (error instanceof MollieApiError) {
      errorMessage = `SCTM - getProfile - error: ${error.detail}, field: ${error.field}`;
    } else {
      errorMessage = `SCTM - getProfile - Failed to get Mollie profile with unknown errors`;
    }

    logger.error(errorMessage, {
      error: toErrorLog(error),
    });
    throw new CustomError(400, errorMessage);
  }
};
