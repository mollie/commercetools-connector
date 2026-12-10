import { createApiRoot } from '../client/create.client';
import { CustomObject } from '@commercetools/platform-sdk';
import {
  CUSTOM_OBJECT_CONTAINER_NAME,
  DEFAULT_PAYMENT_LINK_SETTINGS,
  PAYMENT_LINK_SETTINGS_KEY,
  SETTINGS_CONTAINER_NAME,
} from '../utils/constant.utils';
import { PaymentLinkSettings } from '../types/mollie.types';
import { logger } from '../utils/logger.utils';
import { toErrorLog } from '../utils/error.utils';
import CustomError from '../errors/custom.error';

export const getMethodConfigObjects = async (): Promise<CustomObject[]> => {
  try {
    logger.debug('getMethodConfigObjects - Get all custom objects holding payment methods validation info.');
    const apiRoot = createApiRoot();
    const {
      body: { results: methodObjects },
    } = await apiRoot
      .customObjects()
      .withContainer({
        container: CUSTOM_OBJECT_CONTAINER_NAME,
      })
      .get({
        queryArgs: {
          limit: 50,
        },
      })
      .execute();

    return methodObjects;
  } catch (error: unknown) {
    logger.error(
      'getMethodConfigObjects - Error while getting custom objects holding payment methods validation info.',
      toErrorLog(error),
    );
  }

  return [];
};

export const getSingleMethodConfigObject = async (key: string): Promise<CustomObject> => {
  try {
    logger.debug('getMethodConfigObjects - Get all custom objects holding payment methods validation info.');
    const apiRoot = createApiRoot();
    const { body: methodObjects } = await apiRoot
      .customObjects()
      .withContainerAndKey({
        container: CUSTOM_OBJECT_CONTAINER_NAME,
        key,
      })
      .get()
      .execute();

    return methodObjects;
  } catch (error: unknown) {
    logger.error(
      'getMethodConfigObjects - Error while getting custom object for payment method: ' + key,
      toErrorLog(error),
    );

    throw new CustomError(400, 'getMethodConfigObjects - Error while getting custom object for payment method: ' + key);
  }
};

const isNotFound = (error: unknown): boolean => {
  const { code, statusCode } = (error ?? {}) as { code?: unknown; statusCode?: unknown };
  return code === 404 || statusCode === 404;
};

export const getPaymentLinkSettings = async (): Promise<PaymentLinkSettings> => {
  try {
    const { body } = await createApiRoot()
      .customObjects()
      .withContainerAndKey({
        container: SETTINGS_CONTAINER_NAME,
        key: PAYMENT_LINK_SETTINGS_KEY,
      })
      .get()
      .execute();

    return { ...DEFAULT_PAYMENT_LINK_SETTINGS, ...body.value };
  } catch (error: unknown) {
    if (!isNotFound(error)) {
      logger.error('getPaymentLinkSettings - Error while reading the payment link settings', toErrorLog(error));
      throw error;
    }

    logger.debug('getPaymentLinkSettings - no settings object, using defaults', toErrorLog(error));

    return { ...DEFAULT_PAYMENT_LINK_SETTINGS };
  }
};
