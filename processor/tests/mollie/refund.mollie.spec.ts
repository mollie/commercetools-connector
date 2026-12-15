import { afterEach, describe, expect, it, jest } from '@jest/globals';
import {
  cancelPaymentRefund,
  createPaymentRefund,
  getPaymentRefund,
  listPaymentRefunds,
} from '../../src/mollie/refund.mollie';
import { ErrorResponse } from 'mollie-api-typescript/models/errors';
import {
  PaymentRefundCancelParams,
  PaymentRefundCreateParams,
  PaymentRefundGetParams,
} from '../../src/types/mollie.types';
import CustomError from '../../src/errors/custom.error';
import { logger } from '../../src/utils/logger.utils';

const mockPaymentRefundGet = jest.fn();
const mockPaymentRefundCreate = jest.fn();
const mockPaymentRefundCancel = jest.fn();
const mockPaymentRefundList = jest.fn();

jest.mock('../../src/client/mollie.client', () => ({
  initMollieClient: jest.fn(() => ({
    refunds: {
      get: mockPaymentRefundGet,
      create: mockPaymentRefundCreate,
      cancel: mockPaymentRefundCancel,
      list: mockPaymentRefundList,
    },
  })),
}));

const createMollieApiError = (detail: string): ErrorResponse =>
  Object.assign(Object.create(ErrorResponse.prototype), { message: detail, detail });

describe('createPaymentRefund', () => {
  afterEach(() => {
    jest.clearAllMocks(); // Clear all mocks after each test
  });

  it('should call create refund with the correct parameters', async () => {
    const paymentCreateRefund: PaymentRefundCreateParams = {
      paymentId: 'tr_12345',
      amount: {
        currency: 'EUR',
        value: '10,00',
      },
    };

    await createPaymentRefund(paymentCreateRefund);

    expect(mockPaymentRefundCreate).toHaveBeenCalledTimes(1);
    expect(mockPaymentRefundCreate).toHaveBeenCalledWith({
      paymentId: 'tr_12345',
      refundRequest: { amount: paymentCreateRefund.amount },
    });
  });

  it('with exception', async () => {
    const errorMessage = 'Something wrong happened';
    const mollieApiError = createMollieApiError(errorMessage);

    (mockPaymentRefundCreate as jest.Mock).mockImplementation(() => {
      throw mollieApiError;
    });

    const paymentCreateRefund: PaymentRefundCreateParams = {
      paymentId: 'tr_12345',
      amount: {
        currency: 'EUR',
        value: '10,00',
      },
    };

    try {
      await createPaymentRefund(paymentCreateRefund);
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(CustomError);
      expect(logger.error).toBeCalledTimes(1);
      expect(logger.error).toBeCalledWith(`SCTM - createPaymentRefund - Calling Mollie API - error: ${errorMessage}`, {
        molliePaymentId: paymentCreateRefund.paymentId,
        error: { message: errorMessage },
      });
    }
  });

  it('with unknown exception', async () => {
    (mockPaymentRefundCreate as jest.Mock).mockImplementation(() => {
      throw new Error('Unknown error');
    });

    const paymentCreateRefund: PaymentRefundCreateParams = {
      paymentId: 'tr_12345',
      amount: {
        currency: 'EUR',
        value: '10,00',
      },
    };

    try {
      await createPaymentRefund(paymentCreateRefund);
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(CustomError);
      expect(logger.error).toBeCalledTimes(1);
      expect(logger.error).toBeCalledWith(
        `SCTM - createPaymentRefund - Calling Mollie API - Failed to create refund with unknown errors`,
        {
          molliePaymentId: paymentCreateRefund.paymentId,
          error: { message: 'Unknown error' },
        },
      );
    }
  });
});

describe('getPaymentRefund', () => {
  it('should call get payment refund with the correct parameters', async () => {
    const paymentGetRefundParams: PaymentRefundGetParams = {
      paymentId: 'tr_12345',
    };

    await getPaymentRefund('refund_id_1', paymentGetRefundParams);

    expect(mockPaymentRefundGet).toHaveBeenCalledTimes(1);
    expect(mockPaymentRefundGet).toHaveBeenCalledWith({ paymentId: 'tr_12345', refundId: 'refund_id_1' });
  });

  it('should be able to return a proper error message when error which is an instance of ErrorResponse occurred', async () => {
    const errorMessage = 'Something wrong happened';
    const mollieApiError = createMollieApiError(errorMessage);

    (mockPaymentRefundGet as jest.Mock).mockImplementation(() => {
      throw mollieApiError;
    });

    const paymentGetRefundParams: PaymentRefundGetParams = {
      paymentId: 'tr_12345',
    };

    try {
      await getPaymentRefund('refund_id_1', paymentGetRefundParams);
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(CustomError);
      expect(logger.error).toBeCalledTimes(1);
      expect(logger.error).toBeCalledWith(`SCTM - getPaymentRefund - Calling Mollie API - error: ${errorMessage}`, {
        error: { message: errorMessage },
        molliePaymentId: 'tr_12345',
        mollieRefundId: 'refund_id_1',
      });
    }
  });

  it('should be able to return a proper error message when error which is not an instance of ErrorResponse occurred', async () => {
    const unexpectedError = new CustomError(400, 'dummy message');

    (mockPaymentRefundGet as jest.Mock).mockImplementation(() => {
      throw unexpectedError;
    });

    const paymentGetRefundParams: PaymentRefundGetParams = {
      paymentId: 'tr_12345',
    };

    try {
      await getPaymentRefund('refund_id_1', paymentGetRefundParams);
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(CustomError);
      expect(logger.error).toBeCalledTimes(1);
      expect(logger.error).toBeCalledWith(
        'SCTM - getPaymentRefund - Calling Mollie API - Failed to cancel the refund with unknown errors',
        {
          molliePaymentId: 'tr_12345',
          mollieRefundId: 'refund_id_1',
          error: { message: unexpectedError.message, statusCode: unexpectedError.statusCode },
        },
      );
    }
  });
});

describe('cancelPaymentRefund', () => {
  afterEach(() => {
    jest.clearAllMocks(); // Clear all mocks after each test
  });

  it('should call cancel refund with the correct parameters', async () => {
    const paymentCancelRefund: PaymentRefundCancelParams = {
      paymentId: 'tr_12345',
    };

    await cancelPaymentRefund('refund_id_1', paymentCancelRefund);

    expect(mockPaymentRefundCancel).toHaveBeenCalledTimes(1);
    expect(mockPaymentRefundCancel).toHaveBeenCalledWith({ paymentId: 'tr_12345', refundId: 'refund_id_1' });
  });

  it('should be able to return a proper error message when error which is an instance of ErrorResponse occurred', async () => {
    const errorMessage = 'Something wrong happened';
    const mollieApiError = createMollieApiError(errorMessage);

    (mockPaymentRefundCancel as jest.Mock).mockImplementation(() => {
      throw mollieApiError;
    });

    const paymentCancelRefund: PaymentRefundCancelParams = {
      paymentId: 'tr_12345',
    };

    try {
      await cancelPaymentRefund('refund_id_1', paymentCancelRefund);
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(CustomError);
      expect(logger.error).toBeCalledTimes(1);
      expect(logger.error).toBeCalledWith(`SCTM - cancelPaymentRefund - Calling Mollie API - error: ${errorMessage}`, {
        molliePaymentId: paymentCancelRefund.paymentId,
        mollieRefundId: 'refund_id_1',
        error: { message: errorMessage },
      });
    }
  });

  it('should be able to return a proper error message when error which is not an instance of ErrorResponse occurred', async () => {
    const unexpectedError = new CustomError(400, 'Unknown error');

    (mockPaymentRefundCancel as jest.Mock).mockImplementation(() => {
      throw unexpectedError;
    });

    const paymentCancelRefund: PaymentRefundCancelParams = {
      paymentId: 'tr_12345',
    };

    try {
      await cancelPaymentRefund('refund_id_1', paymentCancelRefund);
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(CustomError);
      expect(logger.error).toBeCalledTimes(1);
      expect(logger.error).toBeCalledWith(
        `SCTM - cancelPaymentRefund - Calling Mollie API - Failed to cancel the refund with unknown errors`,
        {
          molliePaymentId: paymentCancelRefund.paymentId,
          mollieRefundId: 'refund_id_1',
          error: { message: unexpectedError.message, statusCode: unexpectedError.statusCode },
        },
      );
    }
  });
});

describe('listPaymentRefunds', () => {
  it('should list the refunds of the payment in one request', async () => {
    const refunds = [{ id: 're_1', status: 'refunded', amount: { currency: 'EUR', value: '10.00' } }];
    // @ts-expect-error: mockResolvedValue type
    mockPaymentRefundList.mockResolvedValue({ result: { count: 1, embedded: { refunds } } });

    const result = await listPaymentRefunds('tr_12345');

    expect(mockPaymentRefundList).toHaveBeenCalledWith({ paymentId: 'tr_12345', limit: 250 });
    expect(result).toEqual(refunds);
  });

  it('should pass Mollie errors on to the caller', async () => {
    const mollieApiError = createMollieApiError('The payment does not exist');
    // @ts-expect-error: mockRejectedValue type
    mockPaymentRefundList.mockRejectedValue(mollieApiError);

    await expect(listPaymentRefunds('tr_12345')).rejects.toBe(mollieApiError);
  });
});
