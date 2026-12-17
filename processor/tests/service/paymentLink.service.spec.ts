import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Payment } from '@commercetools/platform-sdk';
import {
  createFailedPaymentLinkActions,
  handlePaymentLinkWebhook,
  handleRecreatePaymentLink,
} from '../../src/service/paymentLink.service';
import {
  archiveMolliePaymentLink,
  createMolliePaymentLink,
  getMolliePaymentLink,
  listMolliePaymentLinkPayments,
} from '../../src/mollie/paymentLink.mollie';
import { getPaymentByPaymentLinkId, updatePayment } from '../../src/commercetools/payment.commercetools';
import { getPaymentExtensionUrl } from '../../src/commercetools/extensions.commercetools';
import { getPaymentLinkSettings } from '../../src/commercetools/customObjects.commercetools';
import { getCartFromPayment } from '../../src/commercetools/cart.commercetools';
import {
  CustomFields,
  MOLLIE_SHIPPING_LINE_DESCRIPTION,
  MOLLIE_SURCHARGE_LINE_DESCRIPTION,
} from '../../src/utils/constant.utils';
import CustomError from '../../src/errors/custom.error';
import { logger } from '../../src/utils/logger.utils';
import { MolliePayment } from '../../src/types/mollie.types';

jest.mock('../../src/mollie/paymentLink.mollie', () => ({
  archiveMolliePaymentLink: jest.fn(),
  createMolliePaymentLink: jest.fn(),
  getMolliePaymentLink: jest.fn(),
  listMolliePaymentLinkPayments: jest.fn(),
}));

jest.mock('../../src/commercetools/payment.commercetools', () => ({
  getPaymentByPaymentLinkId: jest.fn(),
  updatePayment: jest.fn(),
}));

jest.mock('../../src/commercetools/extensions.commercetools', () => ({
  getPaymentExtensionUrl: jest.fn(),
}));

jest.mock('../../src/commercetools/customObjects.commercetools', () => ({
  getPaymentLinkSettings: jest.fn(),
}));

jest.mock('../../src/commercetools/cart.commercetools', () => ({
  getCartFromPayment: jest.fn(),
}));

const NOW = new Date('2026-12-09T10:00:00.000Z');
const CT_PAYMENT_ID = 'ct-payment-id';
const EXTENSION_URL = 'https://processor.example.com/processor';
const WEBHOOK_URL = 'https://processor.example.com/webhook?ctPaymentId=ct-payment-id';

const money = { type: 'centPrecision', currencyCode: 'EUR', centAmount: 1000, fractionDigits: 2 } as const;

const productLine = {
  description: 'Product',
  quantity: 1,
  unitPrice: { currency: 'EUR', value: '10.00' },
  totalAmount: { currency: 'EUR', value: '10.00' },
};
const surchargeLine = {
  description: MOLLIE_SURCHARGE_LINE_DESCRIPTION,
  quantity: 1,
  unitPrice: { currency: 'EUR', value: '2.00' },
  totalAmount: { currency: 'EUR', value: '2.00' },
};
const shippingLine = {
  description: MOLLIE_SHIPPING_LINE_DESCRIPTION,
  quantity: 1,
  unitPrice: { currency: 'EUR', value: '4.00' },
  totalAmount: { currency: 'EUR', value: '4.00' },
};
const billingAddress = { givenName: 'Billing', email: 'billing@example.com' };
const shippingAddress = { givenName: 'Shipping' };

const failedMolliePayment = {
  id: 'tr_failed',
  status: 'failed',
  failedAt: NOW.toISOString(),
  method: 'klarna',
  description: 'Order 1',
  amount: { currency: 'EUR', value: '12.00' },
  lines: [productLine, surchargeLine],
  billingAddress,
  shippingAddress,
} as unknown as MolliePayment;

const cartMoney = (centAmount: number) => ({ ...money, centAmount });

const cart = (lineItemCentAmount = 1000) => ({
  id: 'cart-id',
  locale: 'en',
  customerEmail: 'customer@example.com',
  lineItems: [
    {
      name: { en: 'Shirt' },
      variant: { sku: 'SKU-1' },
      quantity: 2,
      totalPrice: cartMoney(lineItemCentAmount),
    },
  ],
  customLineItems: [],
  billingAddress: { firstName: 'Cart', lastName: 'Billing', streetName: 'Main St', streetNumber: '1', country: 'NL' },
  shippingAddress: { firstName: 'Cart', lastName: 'Shipping', country: 'DE' },
});

const cartLines = [
  {
    description: 'Shirt',
    quantity: 2,
    unitPrice: { currency: 'EUR', value: '5.00' },
    totalAmount: { currency: 'EUR', value: '10.00' },
    sku: 'SKU-1',
  },
];
const cartBillingAddress = {
  givenName: 'Cart',
  familyName: 'Billing',
  streetAndNumber: 'Main St 1',
  country: 'NL',
  email: 'customer@example.com',
};
const cartShippingAddress = { givenName: 'Cart', familyName: 'Shipping', country: 'DE' };

const sentRequestBody = () =>
  ((createMolliePaymentLink as jest.Mock).mock.calls[0][0] as { requestBody: Record<string, unknown> }).requestBody;

const createdLink = {
  id: 'pl_new',
  expiresAt: '2027-01-08T10:00:00+00:00',
  links: { paymentLink: { href: 'https://paymentlink.mollie.com/payment/pl_new' } },
};

const ctPayment = (fields: Record<string, unknown> = {}, transactions: unknown[] = []): Payment =>
  ({
    id: CT_PAYMENT_ID,
    version: 3,
    amountPlanned: money,
    transactions,
    custom: { type: { typeId: 'type', id: 'type-id' }, fields },
  }) as unknown as Payment;

const storedLinkFields = (expiresAt?: string) => ({
  [CustomFields.paymentLink.id]: 'pl_old',
  [CustomFields.paymentLink.url]: 'https://paymentlink.mollie.com/payment/pl_old',
  ...(expiresAt ? { [CustomFields.paymentLink.expiresAt]: expiresAt } : {}),
  [CustomFields.paymentLink.recreate]: true,
});

const linkFieldActions = [
  { action: 'setCustomField', name: CustomFields.paymentLink.id, value: 'pl_new' },
  {
    action: 'setCustomField',
    name: CustomFields.paymentLink.url,
    value: 'https://paymentlink.mollie.com/payment/pl_new',
  },
  { action: 'setCustomField', name: CustomFields.paymentLink.expiresAt, value: '2027-01-08T10:00:00+00:00' },
];

const clearErrorAction = { action: 'setCustomField', name: CustomFields.paymentLink.error };

const storedErrorField = { [CustomFields.paymentLink.error]: 'Payment link could not be created: earlier error' };

const resetRecreateAction = { action: 'setCustomField', name: CustomFields.paymentLink.recreate, value: false };

const errorAction = (value: string) => ({ action: 'setCustomField', name: CustomFields.paymentLink.error, value });

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(NOW);
  (getPaymentExtensionUrl as jest.Mock).mockReturnValue(Promise.resolve(EXTENSION_URL));
  (getPaymentLinkSettings as jest.Mock).mockReturnValue(Promise.resolve({ validityDays: 30 }));
  (createMolliePaymentLink as jest.Mock).mockReturnValue(Promise.resolve(createdLink));
});

afterEach(() => {
  jest.useRealTimers();
  jest.resetAllMocks();
});

describe('createFailedPaymentLinkActions', () => {
  it('should create one single-use link from the failed payment and return the link field actions', async () => {
    const actions = await createFailedPaymentLinkActions(ctPayment(), failedMolliePayment);

    expect(createMolliePaymentLink).toHaveBeenCalledTimes(1);
    expect(createMolliePaymentLink).toHaveBeenCalledWith({
      idempotencyKey: 'ct-payment-id_tr_failed',
      requestBody: {
        amount: { currency: 'EUR', value: '10.00' },
        description: 'Order 1',
        reusable: false,
        expiresAt: '2027-01-08T10:00:00.000Z',
        webhookUrl: WEBHOOK_URL,
        lines: [productLine],
        billingAddress,
        shippingAddress,
      },
    });
    expect(actions).toEqual(linkFieldActions);
  });

  it('should clear a stored link error when the link is created', async () => {
    const actions = await createFailedPaymentLinkActions(ctPayment(storedErrorField), failedMolliePayment);

    expect(actions).toEqual([...linkFieldActions, clearErrorAction]);
  });

  it('should send the configured redirect url and validity', async () => {
    (getPaymentLinkSettings as jest.Mock).mockReturnValue(
      Promise.resolve({ validityDays: 7, redirectUrl: 'https://shop.example.com/thanks' }),
    );

    await createFailedPaymentLinkActions(ctPayment(), failedMolliePayment);

    expect(createMolliePaymentLink).toHaveBeenCalledWith(
      expect.objectContaining({
        requestBody: expect.objectContaining({
          redirectUrl: 'https://shop.example.com/thanks',
          expiresAt: '2026-12-16T10:00:00.000Z',
        }),
      }),
    );
  });

  it('should not send redirectUrl without config', async () => {
    await createFailedPaymentLinkActions(ctPayment(), failedMolliePayment);

    const params = (createMolliePaymentLink as jest.Mock).mock.calls[0][0] as { requestBody: object };
    expect(params.requestBody).not.toHaveProperty('redirectUrl');
  });

  it('should not create a second link when the payment already stores one', async () => {
    const actions = await createFailedPaymentLinkActions(
      ctPayment({ [CustomFields.paymentLink.id]: 'pl_old' }),
      failedMolliePayment,
    );

    expect(actions).toEqual([]);
    expect(createMolliePaymentLink).not.toHaveBeenCalled();
    expect(getPaymentLinkSettings).not.toHaveBeenCalled();
  });

  it('should send the same idempotency key and params when the webhook is retried later', async () => {
    await createFailedPaymentLinkActions(ctPayment(), failedMolliePayment);
    jest.setSystemTime(new Date('2026-12-09T10:05:00.000Z'));
    await createFailedPaymentLinkActions(ctPayment(), failedMolliePayment);

    const calls = (createMolliePaymentLink as jest.Mock).mock.calls as [{ idempotencyKey: string }][];
    expect(calls).toHaveLength(2);
    expect(calls[0][0].idempotencyKey).toBe('ct-payment-id_tr_failed');
    expect(calls[1][0]).toEqual(calls[0][0]);
  });

  it('should not read the cart when the failed payment has product lines and both addresses', async () => {
    await createFailedPaymentLinkActions(ctPayment(), failedMolliePayment);

    expect(getCartFromPayment).not.toHaveBeenCalled();
  });

  it('should take lines and addresses from the cart when the failed payment has no product lines', async () => {
    (getCartFromPayment as jest.Mock).mockReturnValue(Promise.resolve(cart()));
    const paymentWithoutShopData = {
      ...failedMolliePayment,
      lines: [shippingLine, surchargeLine],
      billingAddress: undefined,
      shippingAddress: undefined,
    } as unknown as MolliePayment;

    await createFailedPaymentLinkActions(ctPayment(), paymentWithoutShopData);

    expect(getCartFromPayment).toHaveBeenCalledWith(CT_PAYMENT_ID);
    expect(sentRequestBody()).toEqual(
      expect.objectContaining({
        lines: cartLines,
        billingAddress: cartBillingAddress,
        shippingAddress: cartShippingAddress,
      }),
    );
  });

  it('should keep the lines of the failed payment and fill only a missing address from the cart', async () => {
    (getCartFromPayment as jest.Mock).mockReturnValue(Promise.resolve(cart()));
    const paymentWithoutShippingAddress = {
      ...failedMolliePayment,
      shippingAddress: undefined,
    } as unknown as MolliePayment;

    await createFailedPaymentLinkActions(ctPayment(), paymentWithoutShippingAddress);

    expect(sentRequestBody()).toEqual(
      expect.objectContaining({ lines: [productLine], billingAddress, shippingAddress: cartShippingAddress }),
    );
  });

  it('should send no lines and log a warning when the cart lines do not match the amount', async () => {
    (getCartFromPayment as jest.Mock).mockReturnValue(Promise.resolve(cart(900)));
    const paymentWithoutLines = { ...failedMolliePayment, lines: [] } as unknown as MolliePayment;

    const actions = await createFailedPaymentLinkActions(ctPayment(), paymentWithoutLines);

    expect(sentRequestBody()).not.toHaveProperty('lines');
    expect(actions).toEqual(linkFieldActions);
    expect(logger.warn).toHaveBeenCalledWith(
      'SCTM - createFailedPaymentLinkActions - cart lines do not match the amount, payment ct-payment-id',
    );
  });

  it('should create the link from the payment data when the cart cannot be read', async () => {
    (getCartFromPayment as jest.Mock).mockReturnValue(Promise.reject(new CustomError(400, 'no cart')));
    const paymentWithoutShippingAddress = {
      ...failedMolliePayment,
      shippingAddress: undefined,
    } as unknown as MolliePayment;

    const actions = await createFailedPaymentLinkActions(ctPayment(), paymentWithoutShippingAddress);

    expect(sentRequestBody()).not.toHaveProperty('shippingAddress');
    expect(sentRequestBody()).toEqual(expect.objectContaining({ lines: [productLine], billingAddress }));
    expect(actions).toEqual(linkFieldActions);
    expect(logger.warn).toHaveBeenCalledWith(
      'SCTM - createFailedPaymentLinkActions - cart not readable, payment ct-payment-id',
      expect.anything(),
    );
  });

  it('should store a readable error when Mollie rejects the link', async () => {
    (createMolliePaymentLink as jest.Mock).mockReturnValue(
      Promise.reject(new CustomError(400, 'The amount is invalid (field: amount)')),
    );

    const actions = await createFailedPaymentLinkActions(ctPayment(), failedMolliePayment);

    expect(actions).toEqual([errorAction('Payment link could not be created: The amount is invalid (field: amount)')]);
  });

  it('should store a generic error for unexpected errors of the link call', async () => {
    (createMolliePaymentLink as jest.Mock).mockReturnValue(Promise.reject(new Error('boom')));

    const actions = await createFailedPaymentLinkActions(ctPayment(), failedMolliePayment);

    expect(actions).toEqual([errorAction('Payment link could not be created: unknown error')]);
  });

  it('should propagate commercetools errors so that Mollie retries the webhook', async () => {
    (getPaymentExtensionUrl as jest.Mock).mockReturnValue(Promise.reject(new CustomError(400, 'no extension')));

    await expect(createFailedPaymentLinkActions(ctPayment(), failedMolliePayment)).rejects.toThrow('no extension');
    expect(createMolliePaymentLink).not.toHaveBeenCalled();
  });
});

describe('handlePaymentLinkWebhook', () => {
  const linkPayment = (id: string, status: string) => ({
    id,
    status,
    amount: { currency: 'EUR', value: '10.00' },
  });

  const chargeAction = (interactionId: string) => ({
    action: 'addTransaction',
    transaction: {
      type: 'Charge',
      state: 'Success',
      interactionId,
      amount: { type: 'centPrecision', currencyCode: 'EUR', centAmount: 1000, fractionDigits: 2 },
    },
  });

  const failedCharge = { id: 't1', type: 'Charge', state: 'Failure', interactionId: 'tr_failed', amount: money };

  it('should add a Charge Success transaction for the paid link payment', async () => {
    const payment = ctPayment({ [CustomFields.paymentLink.id]: 'pl_1' }, [failedCharge]);
    (getPaymentByPaymentLinkId as jest.Mock).mockReturnValue(Promise.resolve(payment));
    (listMolliePaymentLinkPayments as jest.Mock).mockReturnValue(Promise.resolve([linkPayment('tr_link', 'paid')]));

    await handlePaymentLinkWebhook('pl_1', CT_PAYMENT_ID);

    expect(getPaymentByPaymentLinkId).toHaveBeenCalledWith('pl_1');
    expect(listMolliePaymentLinkPayments).toHaveBeenCalledWith('pl_1');
    expect(updatePayment).toHaveBeenCalledTimes(1);
    expect(updatePayment).toHaveBeenCalledWith(payment, [chargeAction('tr_link')]);
  });

  it('should not add a second Charge for a repeated webhook', async () => {
    const payment = ctPayment({ [CustomFields.paymentLink.id]: 'pl_1' }, [
      failedCharge,
      { id: 't2', type: 'Charge', state: 'Success', interactionId: 'tr_link', amount: money },
    ]);
    (getPaymentByPaymentLinkId as jest.Mock).mockReturnValue(Promise.resolve(payment));
    (listMolliePaymentLinkPayments as jest.Mock).mockReturnValue(Promise.resolve([linkPayment('tr_link', 'paid')]));

    await handlePaymentLinkWebhook('pl_1', CT_PAYMENT_ID);

    expect(updatePayment).not.toHaveBeenCalled();
  });

  it('should log an unsuccessful link payment and not update the payment', async () => {
    const payment = ctPayment({ [CustomFields.paymentLink.id]: 'pl_1' }, [failedCharge]);
    (getPaymentByPaymentLinkId as jest.Mock).mockReturnValue(Promise.resolve(payment));
    (listMolliePaymentLinkPayments as jest.Mock).mockReturnValue(
      Promise.resolve([linkPayment('tr_link_failed', 'failed')]),
    );

    await handlePaymentLinkWebhook('pl_1', CT_PAYMENT_ID);

    expect(logger.info).toHaveBeenCalledWith(
      'SCTM - handlePaymentLinkWebhook - link pl_1 payment tr_link_failed status failed',
    );
    expect(updatePayment).not.toHaveBeenCalled();
  });

  it('should only add the paid payment when the link has failed attempts too', async () => {
    const payment = ctPayment({ [CustomFields.paymentLink.id]: 'pl_1' }, [failedCharge]);
    (getPaymentByPaymentLinkId as jest.Mock).mockReturnValue(Promise.resolve(payment));
    (listMolliePaymentLinkPayments as jest.Mock).mockReturnValue(
      Promise.resolve([linkPayment('tr_link_failed', 'failed'), linkPayment('tr_link', 'paid')]),
    );

    await handlePaymentLinkWebhook('pl_1', CT_PAYMENT_ID);

    expect(updatePayment).toHaveBeenCalledWith(payment, [chargeAction('tr_link')]);
  });

  it('should not update when ctPaymentId does not match and log ids only', async () => {
    const payment = ctPayment({ [CustomFields.paymentLink.id]: 'pl_1' });
    (getPaymentByPaymentLinkId as jest.Mock).mockReturnValue(Promise.resolve(payment));

    await handlePaymentLinkWebhook('pl_1', 'other-payment-id');

    expect(logger.warn).toHaveBeenCalledWith(
      'SCTM - handlePaymentLinkWebhook - ctPaymentId mismatch for payment link pl_1, payment ct-payment-id',
    );
    expect(listMolliePaymentLinkPayments).not.toHaveBeenCalled();
    expect(updatePayment).not.toHaveBeenCalled();
  });

  it('should treat a missing ctPaymentId as mismatch', async () => {
    (getPaymentByPaymentLinkId as jest.Mock).mockReturnValue(
      Promise.resolve(ctPayment({ [CustomFields.paymentLink.id]: 'pl_1' })),
    );

    await handlePaymentLinkWebhook('pl_1', undefined);

    expect(listMolliePaymentLinkPayments).not.toHaveBeenCalled();
    expect(updatePayment).not.toHaveBeenCalled();
  });

  it('should log an unknown link id and return without error', async () => {
    (getPaymentByPaymentLinkId as jest.Mock).mockReturnValue(Promise.resolve(undefined));

    await expect(handlePaymentLinkWebhook('pl_unknown', CT_PAYMENT_ID)).resolves.toBeUndefined();

    expect(logger.warn).toHaveBeenCalledWith('SCTM - handlePaymentLinkWebhook - unknown payment link pl_unknown');
    expect(listMolliePaymentLinkPayments).not.toHaveBeenCalled();
    expect(updatePayment).not.toHaveBeenCalled();
  });

  it('should propagate a failed commercetools update so that Mollie retries', async () => {
    (getPaymentByPaymentLinkId as jest.Mock).mockReturnValue(
      Promise.resolve(ctPayment({ [CustomFields.paymentLink.id]: 'pl_1' }, [failedCharge])),
    );
    (listMolliePaymentLinkPayments as jest.Mock).mockReturnValue(Promise.resolve([linkPayment('tr_link', 'paid')]));
    (updatePayment as jest.Mock).mockReturnValue(Promise.reject(new CustomError(409, 'version conflict')));

    await expect(handlePaymentLinkWebhook('pl_1', CT_PAYMENT_ID)).rejects.toThrow('version conflict');
  });
});

describe('handleRecreatePaymentLink', () => {
  const expiredLink = {
    id: 'pl_old',
    description: 'Order 1',
    amount: { currency: 'EUR', value: '10.00' },
    lines: [productLine],
    billingAddress,
    shippingAddress,
    expiresAt: '2026-12-01T10:00:00+00:00',
    links: { paymentLink: { href: 'https://paymentlink.mollie.com/payment/pl_old' } },
  };

  it('should create one new link from the expired link and overwrite the stored link data', async () => {
    (getMolliePaymentLink as jest.Mock).mockReturnValue(Promise.resolve(expiredLink));

    const response = await handleRecreatePaymentLink(ctPayment(storedLinkFields('2026-12-01T10:00:00.000Z')));

    expect(getMolliePaymentLink).toHaveBeenCalledWith('pl_old');
    expect(createMolliePaymentLink).toHaveBeenCalledTimes(1);
    expect(createMolliePaymentLink).toHaveBeenCalledWith({
      idempotencyKey: 'ct-payment-id_pl_old',
      requestBody: {
        amount: { currency: 'EUR', value: '10.00' },
        description: 'Order 1',
        reusable: false,
        expiresAt: '2027-01-08T10:00:00.000Z',
        webhookUrl: WEBHOOK_URL,
        lines: [productLine],
        billingAddress,
        shippingAddress,
      },
    });
    expect(response).toEqual({ statusCode: 200, actions: [resetRecreateAction, ...linkFieldActions] });
    expect(archiveMolliePaymentLink).not.toHaveBeenCalled();
  });

  it('should clear the error of an earlier refusal when the new link is created', async () => {
    (getMolliePaymentLink as jest.Mock).mockReturnValue(Promise.resolve(expiredLink));

    const response = await handleRecreatePaymentLink(
      ctPayment({ ...storedLinkFields('2026-12-01T10:00:00.000Z'), ...storedErrorField }),
    );

    expect(response).toEqual({
      statusCode: 200,
      actions: [resetRecreateAction, ...linkFieldActions, clearErrorAction],
    });
  });

  it.each([
    { name: 'still active in Mollie', expiresAt: '2026-12-20T10:00:00+00:00' },
    { name: 'without expiry date in Mollie', expiresAt: null },
  ])('should archive the old link before creating the new one when it is $name', async ({ expiresAt }) => {
    (getMolliePaymentLink as jest.Mock).mockReturnValue(
      Promise.resolve({ ...expiredLink, archived: false, expiresAt }),
    );
    (archiveMolliePaymentLink as jest.Mock).mockReturnValue(Promise.resolve(undefined));

    const response = await handleRecreatePaymentLink(ctPayment(storedLinkFields('2026-12-01T10:00:00.000Z')));

    expect(archiveMolliePaymentLink).toHaveBeenCalledTimes(1);
    expect(archiveMolliePaymentLink).toHaveBeenCalledWith('pl_old');
    expect((archiveMolliePaymentLink as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(
      (createMolliePaymentLink as jest.Mock).mock.invocationCallOrder[0],
    );
    expect(response).toEqual({ statusCode: 200, actions: [resetRecreateAction, ...linkFieldActions] });
  });

  it('should not archive a link that is already archived in Mollie', async () => {
    (getMolliePaymentLink as jest.Mock).mockReturnValue(
      Promise.resolve({ ...expiredLink, archived: true, expiresAt: '2026-12-20T10:00:00+00:00' }),
    );

    await handleRecreatePaymentLink(ctPayment(storedLinkFields('2026-12-01T10:00:00.000Z')));

    expect(archiveMolliePaymentLink).not.toHaveBeenCalled();
    expect(createMolliePaymentLink).toHaveBeenCalledTimes(1);
  });

  it('should store a readable error and create no new link when the old link cannot be archived', async () => {
    (getMolliePaymentLink as jest.Mock).mockReturnValue(
      Promise.resolve({ ...expiredLink, archived: false, expiresAt: '2026-12-20T10:00:00+00:00' }),
    );
    (archiveMolliePaymentLink as jest.Mock).mockReturnValue(Promise.reject(new CustomError(400, 'Not allowed')));

    const response = await handleRecreatePaymentLink(ctPayment(storedLinkFields('2026-12-01T10:00:00.000Z')));

    expect(response).toEqual({
      statusCode: 200,
      actions: [resetRecreateAction, errorAction('The old payment link could not be archived: Not allowed')],
    });
    expect(createMolliePaymentLink).not.toHaveBeenCalled();
  });

  it('should store a readable error and reset the field when Mollie rejects the new link', async () => {
    (getMolliePaymentLink as jest.Mock).mockReturnValue(Promise.resolve(expiredLink));
    (createMolliePaymentLink as jest.Mock).mockReturnValue(Promise.reject(new CustomError(400, 'Invalid')));

    const response = await handleRecreatePaymentLink(ctPayment(storedLinkFields('2026-12-01T10:00:00.000Z')));

    expect(response).toEqual({
      statusCode: 200,
      actions: [resetRecreateAction, errorAction('Payment link could not be created: Invalid')],
    });
  });

  it.each([
    {
      name: 'no link',
      payment: ctPayment({ [CustomFields.paymentLink.recreate]: true }),
      reason: 'No payment link exists for this payment.',
    },
    {
      name: 'paid payment',
      payment: ctPayment(storedLinkFields('2026-12-01T10:00:00.000Z'), [
        { id: 't1', type: 'Charge', state: 'Success', interactionId: 'tr_link', amount: money },
      ]),
      reason: 'The payment is already paid.',
    },
    {
      name: 'missing expiry date',
      payment: ctPayment(storedLinkFields()),
      reason: 'The payment link has no expiry date. Set the expiry date to a past date to re-create the link.',
    },
    {
      name: 'active link',
      payment: ctPayment(storedLinkFields('2026-12-20T10:00:00.000Z')),
      reason: 'The payment link is still active.',
    },
  ])('should refuse the re-create for $name', async ({ payment, reason }) => {
    const response = await handleRecreatePaymentLink(payment);

    expect(response).toEqual({ statusCode: 200, actions: [resetRecreateAction, errorAction(reason)] });
    expect(getMolliePaymentLink).not.toHaveBeenCalled();
    expect(createMolliePaymentLink).not.toHaveBeenCalled();
  });

  it('should reject the extension call when the expired link cannot be read from Mollie', async () => {
    (getMolliePaymentLink as jest.Mock).mockReturnValue(Promise.reject(new CustomError(400, 'Not found')));

    await expect(handleRecreatePaymentLink(ctPayment(storedLinkFields('2026-12-01T10:00:00.000Z')))).rejects.toThrow(
      'Not found',
    );
    expect(createMolliePaymentLink).not.toHaveBeenCalled();
  });
});
