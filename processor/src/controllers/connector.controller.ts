import { logger } from '../utils/logger.utils';
import { toErrorLog } from '../utils/error.utils';
import { Request, Response } from 'express';
import { apiError } from '../api/error.api';
import { formatErrorResponse } from '../errors/mollie.error';
import { getProfile } from '../mollie/profile.mollie';

export const healthCheck = async (request: Request, response: Response) => {
  try {
    logger.debug('SCTM - healthCheck - The connector is running healthily.');
    return response.status(200).json('The connector is running healthily.');
  } catch (error) {
    logger.error('SCTM - healthCheck - Unexpected error occurred when processing request', toErrorLog(error));
    return apiError(response, formatErrorResponse(error).errors);
  }
};

export const mollieStatus = async (request: Request, response: Response) => {
  try {
    logger.debug('SCTM - mollieStatus - Checking Mollie API status.');
    const profile = await getProfile();
    logger.debug('SCTM - mollieStatus - Mollie API status is functioning.');
    return response.status(200).json({
      mode: profile.mode,
      name: profile.name,
      website: profile.website,
      status: profile.status,
    });
  } catch (error) {
    logger.error('SCTM - mollieStatus - Unexpected error occurred when processing request', toErrorLog(error));
    return response.status(502).json({ error: 'Mollie API request failed' });
  }
};
