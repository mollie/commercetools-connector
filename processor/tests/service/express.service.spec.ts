import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Cart, Payment } from '@commercetools/platform-sdk';
import { PaymentResponse as MPayment } from 'mollie-api-typescript/models';
import {
  getDuplicatePaymentFlag,
  handleCreateExpressSession,
  handleExpressPaymentWebhook,
  handleExpressShippingCallback,
} from '../../src/service/express.service';
import { createMollieSession, getPaymentLineReferences } from '../../src/mollie/payment.mollie';
import { getPaymentExtension } from '../../src/commercetools/extensions.commercetools';
import { findCartWithPayments, getCartFromPayment, updateCart } from '../../src/commercetools/cart.commercetools';
import { getPaymentById, updatePayment } from '../../src/commercetools/payment.commercetools';
import { getShippingMethodsMatchingCartLocation } from '../../src/commercetools/shippingMethod.commercetools';
import { hashCallbackToken } from '../../src/utils/express.utils';

jest.mock('node:crypto', () => ({
  ...jest.requireActual<typeof import('node:crypto')>('node:crypto'),
  randomUUID: () => 'uuid-1',
}));
jest.mock('../../src/mollie/payment.mollie');
jest.mock('../../src/commercetools/extensions.commercetools');
jest.mock('../../src/commercetools/cart.commercetools');
jest.mock('../../src/commercetools/payment.commercetools');
jest.mock('../../src/commercetools/shippingMethod.commercetools');

const cart = {
  id: 'cart-id',
  cartState: 'Active',
  locale: 'de',
  lineItems: [
    {
      name: { de: 'Artikel' },
      quantity: 1,
      price: { value: { centAmount: 1000 } },
      totalPrice: { centAmount: 1000 },
      variant: {},
    },
  ],
  customLineItems: [],
  totalPrice: { currencyCode: 'EUR', centAmount: 1000, fractionDigits: 2 },
} as unknown as Cart;

const ctPayment = (fields: Record<string, string>, overrides: Partial<Payment> = {}): Payment =>
  ({
    id: 'payment-id',
    version: 3,
    amountPlanned: { type: 'centPrecision', currencyCode: 'EUR', centAmount: 1000, fractionDigits: 2 },
    transactions: [],
    interfaceInteractions: [],
    paymentMethodInfo: {},
    custom: { fields },
    ...overrides,
  }) as unknown as Payment;

const callbackToken = 'c'.repeat(64);

const storedSession = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    sessionId: 'sess_current',
    clientAccessToken: 'token',
    sessionRef: 'ref-current',
    amount: { currency: 'EUR', value: '10.00' },
    shipping: 'dynamic',
    createdAt: '2026-12-02T10:00:00+00:00',
    callbackTokenHash: hashCallbackToken(callbackToken),
    ...overrides,
  });

const molliePayment = (overrides: Record<string, unknown> = {}): MPayment =>
  ({
    id: 'tr_123',
    status: 'paid',
    method: 'creditcard',
    createdAt: '2026-12-02T10:05:00+00:00',
    amount: { currency: 'EUR', value: '14.95' },
    metadata: { ctPaymentId: 'payment-id', ctCartId: 'cart-id', sessionRef: 'ref-current' },
    details: { wallet: 'googlepay', cardNumber: '1234' },
    billingAddress: { email: 'shopper@example.com' },
    shippingAddress: {
      givenName: 'Given',
      familyName: 'Family',
      streetAndNumber: 'Street 1',
      postalCode: '12345',
      city: 'City',
      country: 'DE',
    },
    lines: [
      { type: 'physical', description: 'Item', totalAmount: { currency: 'EUR', value: '10.00' } },
      { type: 'shipping_fee', totalAmount: { currency: 'EUR', value: '4.95' } },
    ],
    ...overrides,
  }) as unknown as MPayment;

describe('Test express.service.ts', () => {
  beforeEach(() => {
    // The SDK drops lines[].reference, so the service reads it raw.
    (getPaymentLineReferences as jest.Mock).mockReturnValue(
      Promise.resolve([{ type: 'physical' }, { type: 'shipping_fee', reference: 'key:standard' }]),
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('handleCreateExpressSession', () => {
    const setup = () => {
      (getPaymentExtension as jest.Mock).mockReturnValue(
        Promise.resolve({ destination: { type: 'HTTP', url: 'https://processor.test/processor' } }),
      );
      (getCartFromPayment as jest.Mock).mockReturnValue(Promise.resolve(cart));
      (createMollieSession as jest.Mock).mockReturnValue(
        Promise.resolve({
          id: 'sess_new',
          status: 'open',
          clientAccessToken: 'client-token',
          amount: { currency: 'EUR', value: '10.00' },
          createdAt: '2026-12-02T10:00:00+00:00',
        }),
      );
    };

    it('should create a session and store id, token and sessionRef', async () => {
      setup();
      const request = { description: 'Order 1', redirectUrl: 'https://shop.test/return' };

      const result = await handleCreateExpressSession(
        ctPayment({ sctm_express_session_request: JSON.stringify(request) }),
      );

      expect(createMollieSession).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: { currency: 'EUR', value: '10.00' },
          metadata: { ctPaymentId: 'payment-id', ctCartId: 'cart-id', sessionRef: 'uuid-1' },
          payment: { webhookUrl: 'https://processor.test/webhook' },
        }),
      );
      expect((createMollieSession as jest.Mock).mock.calls[0][0]).not.toHaveProperty('shipping');

      expect(result.statusCode).toBe(201);
      expect(result.actions?.[0]).toMatchObject({ action: 'setCustomField', name: 'sctm_express_session_response' });
      expect(JSON.parse((result.actions?.[0] as any).value as string)).toEqual({
        sessionId: 'sess_new',
        clientAccessToken: 'client-token',
        sessionRef: 'uuid-1',
        amount: { currency: 'EUR', value: '10.00' },
        shipping: 'none',
        createdAt: '2026-12-02T10:00:00+00:00',
        fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
      });
      expect(result.actions?.[1]).toEqual({
        action: 'setCustomField',
        name: 'sctm_express_session_request',
        value: '',
      });
      expect(result.actions?.[2]).toMatchObject({
        action: 'addInterfaceInteraction',
        fields: { sctm_action_type: 'createExpressSession' },
      });
    });

    it('should set a tokenized callback URL and store only its hash with dynamic shipping', async () => {
      setup();
      const request = {
        description: 'Order 1',
        redirectUrl: 'https://shop.test/return',
        shipping: 'dynamic',
      };

      const result = await handleCreateExpressSession(
        ctPayment({ sctm_express_session_request: JSON.stringify(request) }),
      );

      const callbackUrl = new URL(
        ((createMollieSession as jest.Mock).mock.calls[0][0] as any).shipping.callbackUrl as string,
      );
      expect(callbackUrl.origin + callbackUrl.pathname).toBe('https://processor.test/express/shipping-options');
      expect(callbackUrl.searchParams.get('payment')).toBe('payment-id');

      const token = callbackUrl.searchParams.get('ref') as string;
      const stored = JSON.parse((result.actions?.[0] as any).value as string);
      expect(stored.shipping).toBe('dynamic');
      expect(stored.callbackTokenHash).toBe(hashCallbackToken(token));
      expect(JSON.stringify(result.actions)).not.toContain(token);
    });

    it.each([
      ['Charge', 'Success'],
      ['Authorization', 'Success'],
    ])('should refuse a new session when the payment has a %s transaction in state %s', async (type, state) => {
      setup();
      const request = { description: 'Order 1', redirectUrl: 'https://shop.test/return' };

      await expect(
        handleCreateExpressSession(
          ctPayment({ sctm_express_session_request: JSON.stringify(request) }, {
            transactions: [{ type, state }],
          } as unknown as Partial<Payment>),
        ),
      ).rejects.toThrow('A payment of the cart already has a successful transaction');
      expect(createMollieSession).not.toHaveBeenCalled();
    });

    it('should refuse a new session when another payment of the cart is paid', async () => {
      setup();
      (getCartFromPayment as jest.Mock).mockReturnValue(
        Promise.resolve({
          ...cart,
          paymentInfo: {
            payments: [
              { id: 'payment-id', obj: { id: 'payment-id', transactions: [] } },
              {
                id: 'redirect-payment',
                obj: {
                  id: 'redirect-payment',
                  transactions: [{ type: 'Charge', state: 'Success', interactionId: 'tr_redirect' }],
                },
              },
            ],
          },
        }),
      );
      const request = { description: 'Order 1', redirectUrl: 'https://shop.test/return' };

      await expect(
        handleCreateExpressSession(ctPayment({ sctm_express_session_request: JSON.stringify(request) })),
      ).rejects.toThrow('A payment of the cart already has a successful transaction');
      expect(getCartFromPayment).toHaveBeenCalledWith('payment-id', { expandPayments: true });
      expect(createMollieSession).not.toHaveBeenCalled();
    });

    it('should allow a new session while another payment of the cart is pending', async () => {
      setup();
      (getCartFromPayment as jest.Mock).mockReturnValue(
        Promise.resolve({
          ...cart,
          paymentInfo: {
            payments: [
              {
                id: 'redirect-payment',
                obj: {
                  id: 'redirect-payment',
                  transactions: [{ type: 'Charge', state: 'Pending', interactionId: 'tr_redirect' }],
                },
              },
            ],
          },
        }),
      );
      const request = { description: 'Order 1', redirectUrl: 'https://shop.test/return' };

      const result = await handleCreateExpressSession(
        ctPayment({ sctm_express_session_request: JSON.stringify(request) }),
      );

      expect(result.statusCode).toBe(201);
    });

    it('should take the amount from the cart without the Mollie surcharge and set amountPlanned', async () => {
      setup();
      (getCartFromPayment as jest.Mock).mockReturnValue(
        Promise.resolve({
          ...cart,
          customLineItems: [{ id: 'surcharge-id', key: 'mollie-surcharge-line-item', totalPrice: { centAmount: 29 } }],
          totalPrice: { currencyCode: 'EUR', centAmount: 1529, fractionDigits: 2 },
          shippingInfo: {
            shippingMethodName: 'Standard',
            price: { currencyCode: 'EUR', centAmount: 500, fractionDigits: 2 },
          },
        }),
      );
      const request = { description: 'Order 1', redirectUrl: 'https://shop.test/return' };

      const result = await handleCreateExpressSession(
        ctPayment({ sctm_express_session_request: JSON.stringify({ ...request, shipping: 'dynamic' }) }),
      );

      expect(createMollieSession).toHaveBeenCalledWith(
        expect.objectContaining({ amount: { currency: 'EUR', value: '10.00' } }),
      );
      expect(result.actions?.some((action) => action.action === 'changeAmountPlanned')).toBe(false);

      (createMollieSession as jest.Mock).mockReturnValue(
        Promise.resolve({ id: 'sess_new', status: 'open', clientAccessToken: 'client-token' }),
      );
      const withShipping = await handleCreateExpressSession(
        ctPayment({ sctm_express_session_request: JSON.stringify(request) }),
      );

      expect((createMollieSession as jest.Mock).mock.calls[1][0]).toMatchObject({
        amount: { currency: 'EUR', value: '15.00' },
      });
      expect(withShipping.actions?.[0]).toEqual({
        action: 'changeAmountPlanned',
        amount: { type: 'centPrecision', currencyCode: 'EUR', centAmount: 1500, fractionDigits: 2 },
      });
    });

    it.each([
      ['Charge', 'Pending'],
      ['Authorization', 'Pending'],
    ])('should allow a new session while a %s transaction is %s (first paid wins)', async (type, state) => {
      setup();
      const request = { description: 'Order 1', redirectUrl: 'https://shop.test/return' };

      const result = await handleCreateExpressSession(
        ctPayment({ sctm_express_session_request: JSON.stringify(request) }, {
          transactions: [{ type, state, interactionId: 'tr_redirect' }],
        } as unknown as Partial<Payment>),
      );

      expect(result.statusCode).toBe(201);
    });

    it('should allow a new session after a failed transaction', async () => {
      setup();
      const request = { description: 'Order 1', redirectUrl: 'https://shop.test/return' };

      const result = await handleCreateExpressSession(
        ctPayment({ sctm_express_session_request: JSON.stringify(request) }, {
          transactions: [{ type: 'Charge', state: 'Failure' }],
        } as unknown as Partial<Payment>),
      );

      expect(result.statusCode).toBe(201);
    });

    it('should reject a cart with shipping mode Multiple', async () => {
      setup();
      (getCartFromPayment as jest.Mock).mockReturnValue(Promise.resolve({ ...cart, shippingMode: 'Multiple' }));
      const request = { description: 'Order 1', redirectUrl: 'https://shop.test/return' };

      await expect(
        handleCreateExpressSession(ctPayment({ sctm_express_session_request: JSON.stringify(request) })),
      ).rejects.toThrow('Express requires a cart with shipping mode Single');
      expect(createMollieSession).not.toHaveBeenCalled();
    });

    it('should reject a cart in another currency', async () => {
      setup();
      (getCartFromPayment as jest.Mock).mockReturnValue(
        Promise.resolve({ ...cart, totalPrice: { currencyCode: 'CHF', centAmount: 1000 } }),
      );
      const request = { description: 'Order 1', redirectUrl: 'https://shop.test/return' };

      await expect(
        handleCreateExpressSession(ctPayment({ sctm_express_session_request: JSON.stringify(request) })),
      ).rejects.toThrow('Cart and payment currencies differ');
      expect(createMollieSession).not.toHaveBeenCalled();
    });
  });

  describe('session reuse', () => {
    const request = { description: 'Order 1', redirectUrl: 'https://shop.test/return', shipping: 'dynamic' };
    const sessionCreatedAt = Date.parse('2026-12-02T10:00:00+00:00');

    const createStoredSession = async (): Promise<string> => {
      const result = await handleCreateExpressSession(
        ctPayment({ sctm_express_session_request: JSON.stringify(request) }),
      );
      (createMollieSession as jest.Mock).mockClear();
      return (result.actions?.[0] as any).value as string;
    };

    const paymentWithStoredSession = (stored: string, overrides: Partial<Payment> = {}) =>
      ctPayment(
        { sctm_express_session_response: stored, sctm_express_session_request: JSON.stringify(request) },
        overrides,
      );

    beforeEach(() => {
      (getPaymentExtension as jest.Mock).mockReturnValue(
        Promise.resolve({ destination: { type: 'HTTP', url: 'https://processor.test/processor' } }),
      );
      (getCartFromPayment as jest.Mock).mockReturnValue(Promise.resolve(cart));
      (createMollieSession as jest.Mock).mockReturnValue(
        Promise.resolve({
          id: 'sess_new',
          status: 'open',
          clientAccessToken: 'client-token',
          amount: { currency: 'EUR', value: '10.00' },
          createdAt: '2026-12-02T10:00:00+00:00',
        }),
      );
      jest.spyOn(Date, 'now').mockReturnValue(sessionCreatedAt + 60_000);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('should store a fingerprint of the session request', async () => {
      const stored = JSON.parse(await createStoredSession());

      expect(stored.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    });

    it('should return the stored session for an unchanged cart without calling Mollie', async () => {
      const stored = await createStoredSession();

      const result = await handleCreateExpressSession(paymentWithStoredSession(stored));

      expect(createMollieSession).not.toHaveBeenCalled();
      expect(result.statusCode).toBe(200);
      expect(result.actions).toEqual([{ action: 'setCustomField', name: 'sctm_express_session_request', value: '' }]);
    });

    it('should create a new session when the cart changed', async () => {
      const stored = await createStoredSession();
      (getCartFromPayment as jest.Mock).mockReturnValue(
        Promise.resolve({
          ...cart,
          lineItems: [{ ...cart.lineItems[0], quantity: 2, totalPrice: { centAmount: 2000 } }],
          totalPrice: { currencyCode: 'EUR', centAmount: 2000, fractionDigits: 2 },
        }),
      );

      const result = await handleCreateExpressSession(paymentWithStoredSession(stored));

      expect(createMollieSession).toHaveBeenCalledTimes(1);
      expect(result.statusCode).toBe(201);
    });

    it('should create a new session when the request changed', async () => {
      const stored = await createStoredSession();

      await handleCreateExpressSession(
        ctPayment({
          sctm_express_session_response: stored,
          sctm_express_session_request: JSON.stringify({ ...request, locale: 'de_DE' }),
        }),
      );

      expect(createMollieSession).toHaveBeenCalledTimes(1);
    });

    it('should create a new session when the stored one is 30 minutes old', async () => {
      const stored = await createStoredSession();
      jest.spyOn(Date, 'now').mockReturnValue(sessionCreatedAt + 30 * 60_000);

      await handleCreateExpressSession(paymentWithStoredSession(stored));

      expect(createMollieSession).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['Failure', '2026-12-02T10:00:30.000Z'],
      ['Pending', '2026-12-02T10:00:30.000Z'],
      ['Failure', undefined],
    ])('should create a new session when a %s transaction was added since (timestamp %s)', async (state, timestamp) => {
      const stored = await createStoredSession();

      await handleCreateExpressSession(
        paymentWithStoredSession(stored, {
          transactions: [{ type: 'Charge', state, timestamp, interactionId: 'tr_used' }],
        } as unknown as Partial<Payment>),
      );

      expect(createMollieSession).toHaveBeenCalledTimes(1);
    });

    it('should reuse the session when the only transaction is older than the session', async () => {
      const stored = await createStoredSession();

      await handleCreateExpressSession(
        paymentWithStoredSession(stored, {
          transactions: [{ type: 'Charge', state: 'Failure', timestamp: '2026-12-02T09:50:00.000Z' }],
        } as unknown as Partial<Payment>),
      );

      expect(createMollieSession).not.toHaveBeenCalled();
    });

    it('should create a new session when the stored one has no fingerprint', async () => {
      await handleCreateExpressSession(paymentWithStoredSession(storedSession()));

      expect(createMollieSession).toHaveBeenCalledTimes(1);
    });
  });

  describe('cart change with a new session', () => {
    // The cart changed from 10.00 to 25.00: the shop sends a new request on the same payment.
    const changedRequest = {
      description: 'Order 1',
      redirectUrl: 'https://shop.test/return',
      shipping: 'dynamic',
    };
    const paymentWithCurrentSession = () =>
      ctPayment(
        {
          sctm_express_session_response: storedSession(),
          sctm_express_session_request: JSON.stringify(changedRequest),
        },
        {
          amountPlanned: { type: 'centPrecision', currencyCode: 'EUR', centAmount: 2500, fractionDigits: 2 },
        } as unknown as Partial<Payment>,
      );

    beforeEach(() => {
      (getPaymentExtension as jest.Mock).mockReturnValue(
        Promise.resolve({ destination: { type: 'HTTP', url: 'https://processor.test/processor' } }),
      );
      (getCartFromPayment as jest.Mock).mockReturnValue(
        Promise.resolve({
          ...cart,
          lineItems: [
            {
              name: { de: 'Artikel' },
              quantity: 1,
              price: { value: { centAmount: 2500 } },
              totalPrice: { centAmount: 2500 },
              variant: {},
            },
          ],
          totalPrice: { currencyCode: 'EUR', centAmount: 2500, fractionDigits: 2 },
        }),
      );
      (createMollieSession as jest.Mock).mockReturnValue(
        Promise.resolve({
          id: 'sess_changed',
          status: 'open',
          clientAccessToken: 'changed-token',
          amount: { currency: 'EUR', value: '25.00' },
          createdAt: '2026-12-02T10:10:00+00:00',
        }),
      );
    });

    it('should create a new session with the changed amount and replace the stored session', async () => {
      const result = await handleCreateExpressSession(paymentWithCurrentSession());

      expect(createMollieSession).toHaveBeenCalledTimes(1);
      expect(createMollieSession).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: { currency: 'EUR', value: '25.00' },
          lines: [expect.objectContaining({ totalAmount: { currency: 'EUR', value: '25.00' } })],
          metadata: { ctPaymentId: 'payment-id', ctCartId: 'cart-id', sessionRef: 'uuid-1' },
        }),
      );

      expect(result.statusCode).toBe(201);
      const stored = JSON.parse((result.actions?.[0] as any).value as string);
      expect(result.actions?.[0]).toMatchObject({ action: 'setCustomField', name: 'sctm_express_session_response' });
      expect(stored).toMatchObject({
        sessionId: 'sess_changed',
        clientAccessToken: 'changed-token',
        sessionRef: 'uuid-1',
        amount: { currency: 'EUR', value: '25.00' },
      });
      expect(stored.sessionRef).not.toBe('ref-current');
      expect(stored.callbackTokenHash).not.toBe(hashCallbackToken(callbackToken));
      expect(result.actions?.[1]).toEqual({
        action: 'setCustomField',
        name: 'sctm_express_session_request',
        value: '',
      });
    });

    it('should not book a payment of the session that was replaced by the cart change', async () => {
      const result = await handleCreateExpressSession(paymentWithCurrentSession());
      const newSession = (result.actions?.[0] as any).value as string;

      // The payment after the extension applied the update actions: only the new session is stored.
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(
          ctPayment({ sctm_express_session_response: newSession }, {
            amountPlanned: { type: 'centPrecision', currencyCode: 'EUR', centAmount: 2500, fractionDigits: 2 },
          } as unknown as Partial<Payment>),
        ),
      );

      // The shopper still pays the component of the old session (10.00 cart, e.g. a second tab).
      const webhookResult = await handleExpressPaymentWebhook(
        molliePayment({
          amount: { currency: 'EUR', value: '10.00' },
          metadata: { ctPaymentId: 'payment-id', ctCartId: 'cart-id', sessionRef: 'ref-current' },
        }),
      );

      expect(webhookResult).toBe(true);
      expect(updateCart).not.toHaveBeenCalled();
      expect(updatePayment).toHaveBeenCalledTimes(1);
      const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
      expect(actions).toHaveLength(1);
      expect(actions[0]).toMatchObject({
        action: 'addInterfaceInteraction',
        fields: { sctm_action_type: 'expressStalePayment' },
      });
      expect(JSON.parse(actions[0].fields.sctm_response)).toMatchObject({
        sessionRef: 'ref-current',
        currentSessionRef: 'uuid-1',
      });
      expect(actions.some((action) => action.action === 'addTransaction')).toBe(false);
    });
  });

  describe('handleExpressPaymentWebhook', () => {
    beforeEach(() => {
      (findCartWithPayments as jest.Mock).mockReset();
    });

    it('should return undefined for payments without Express metadata', async () => {
      expect(await handleExpressPaymentWebhook(molliePayment({ metadata: null }))).toBeUndefined();
      expect(await handleExpressPaymentWebhook(molliePayment({ metadata: { ctPaymentId: 'x' } }))).toBeUndefined();
      expect(getPaymentById).not.toHaveBeenCalled();
    });

    it('should not add a second transaction when a parallel webhook already booked it', async () => {
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(
          ctPayment({ sctm_express_session_response: storedSession() }, {
            transactions: [{ interactionId: 'tr_123' }],
          } as unknown as Partial<Payment>),
        ),
      );

      expect(await handleExpressPaymentWebhook(molliePayment())).toBeUndefined();
      expect(updatePayment).not.toHaveBeenCalled();
      expect(updateCart).not.toHaveBeenCalled();
    });

    it('should return undefined when the payment has no Express session', async () => {
      (getPaymentById as jest.Mock).mockReturnValue(Promise.resolve(ctPayment({})));

      expect(await handleExpressPaymentWebhook(molliePayment())).toBeUndefined();
    });

    it('should flag an unreadable session response once and stop retries', async () => {
      const payment = ctPayment({ sctm_express_session_response: '{broken' });
      (getPaymentById as jest.Mock).mockReturnValue(Promise.resolve(payment));

      expect(await handleExpressPaymentWebhook(molliePayment())).toBe(true);
      const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
      expect(actions).toHaveLength(1);
      expect(actions[0]).toMatchObject({ fields: { sctm_action_type: 'expressUnreadableSession' } });

      jest.clearAllMocks();
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(
          ctPayment({ sctm_express_session_response: '{broken' }, {
            interfaceInteractions: [
              {
                fields: {
                  sctm_action_type: 'expressUnreadableSession',
                  sctm_request: JSON.stringify({ molliePaymentId: 'tr_123' }),
                },
              },
            ],
          } as unknown as Partial<Payment>),
        ),
      );

      expect(await handleExpressPaymentWebhook(molliePayment())).toBe(true);
      expect(updatePayment).not.toHaveBeenCalled();
    });

    it('should retry a cart update once with the current version on a version conflict', async () => {
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(ctPayment({ sctm_express_session_response: storedSession() })),
      );
      (findCartWithPayments as jest.Mock).mockReturnValue(Promise.resolve({ ...cart, version: 1 }));
      const conflict = { statusCode: 409, body: { errors: [{ code: 'ConcurrentModification', currentVersion: 4 }] } };
      (updateCart as jest.Mock)
        .mockReturnValueOnce(Promise.reject(conflict))
        .mockReturnValueOnce(Promise.resolve({ ...cart, version: 5 }))
        .mockReturnValueOnce(
          Promise.resolve({ ...cart, version: 6, totalPrice: { currencyCode: 'EUR', centAmount: 1495 } }),
        );

      await handleExpressPaymentWebhook(molliePayment());

      expect(updateCart).toHaveBeenCalledTimes(3);
      expect((updateCart as jest.Mock).mock.calls[1][0]).toMatchObject({ version: 4 });
      expect((updateCart as jest.Mock).mock.calls[2][0]).toMatchObject({ version: 5 });
      const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
      expect(actions.some((action) => action.action === 'addInterfaceInteraction')).toBe(false);
    });

    it('should flag a second version conflict instead of retrying again', async () => {
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(ctPayment({ sctm_express_session_response: storedSession() })),
      );
      (findCartWithPayments as jest.Mock).mockReturnValue(Promise.resolve(cart));
      const conflict = { statusCode: 409, body: { errors: [{ code: 'ConcurrentModification', currentVersion: 4 }] } };
      (updateCart as jest.Mock).mockReturnValue(Promise.reject(conflict));

      await handleExpressPaymentWebhook(molliePayment());

      expect(updateCart).toHaveBeenCalledTimes(2);
      const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
      expect(actions[0]).toMatchObject({ fields: { sctm_action_type: 'expressWriteBackFailed' } });
      expect(actions[actions.length - 1].action).toBe('addTransaction');
    });

    it('should flag a payment of an outdated session once and add no transaction', async () => {
      const payment = ctPayment({ sctm_express_session_response: storedSession() });
      (getPaymentById as jest.Mock).mockReturnValue(Promise.resolve(payment));

      const result = await handleExpressPaymentWebhook(
        molliePayment({ metadata: { ctPaymentId: 'payment-id', ctCartId: 'cart-id', sessionRef: 'ref-old' } }),
      );

      expect(result).toBe(true);
      expect(updatePayment).toHaveBeenCalledTimes(1);
      const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
      expect(actions).toHaveLength(1);
      expect(actions[0]).toMatchObject({
        action: 'addInterfaceInteraction',
        fields: { sctm_action_type: 'expressStalePayment' },
      });
      expect(findCartWithPayments).not.toHaveBeenCalled();
    });

    it('should not flag an outdated session twice', async () => {
      const payment = ctPayment({ sctm_express_session_response: storedSession() }, {
        interfaceInteractions: [
          {
            fields: {
              sctm_action_type: 'expressStalePayment',
              sctm_request: JSON.stringify({ molliePaymentId: 'tr_123' }),
            },
          },
        ],
      } as unknown as Partial<Payment>);
      (getPaymentById as jest.Mock).mockReturnValue(Promise.resolve(payment));

      const result = await handleExpressPaymentWebhook(
        molliePayment({ metadata: { ctPaymentId: 'payment-id', ctCartId: 'cart-id', sessionRef: 'ref-old' } }),
      );

      expect(result).toBe(true);
      expect(updatePayment).not.toHaveBeenCalled();
    });

    it.each(['Charge', 'Authorization'])(
      'should flag a payment made after another paid %s once, without write back or transaction',
      async (type) => {
        const payment = ctPayment({ sctm_express_session_response: storedSession() }, {
          transactions: [{ type, state: 'Success', interactionId: 'tr_redirect' }],
        } as unknown as Partial<Payment>);
        (getPaymentById as jest.Mock).mockReturnValue(Promise.resolve(payment));

        const result = await handleExpressPaymentWebhook(molliePayment());

        expect(result).toBe(true);
        expect(updateCart).not.toHaveBeenCalled();
        expect(updatePayment).toHaveBeenCalledTimes(1);
        const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
        expect(actions).toHaveLength(1);
        expect(actions[0]).toMatchObject({
          action: 'addInterfaceInteraction',
          fields: { sctm_action_type: 'expressDuplicatePayment' },
        });
        expect(JSON.parse(actions[0].fields.sctm_response)).toMatchObject({ paidInteractionId: 'tr_redirect' });
      },
    );

    it('should not flag a duplicate payment twice', async () => {
      const payment = ctPayment({ sctm_express_session_response: storedSession() }, {
        transactions: [{ type: 'Charge', state: 'Success', interactionId: 'tr_redirect' }],
        interfaceInteractions: [
          {
            fields: {
              sctm_action_type: 'expressDuplicatePayment',
              sctm_request: JSON.stringify({ molliePaymentId: 'tr_123' }),
            },
          },
        ],
      } as unknown as Partial<Payment>);
      (getPaymentById as jest.Mock).mockReturnValue(Promise.resolve(payment));

      expect(await handleExpressPaymentWebhook(molliePayment())).toBe(true);
      expect(updatePayment).not.toHaveBeenCalled();
    });

    it('should neither book nor flag an unpaid payment when another payment is already paid', async () => {
      const payment = ctPayment({ sctm_express_session_response: storedSession() }, {
        transactions: [{ type: 'Charge', state: 'Success', interactionId: 'tr_redirect' }],
      } as unknown as Partial<Payment>);
      (getPaymentById as jest.Mock).mockReturnValue(Promise.resolve(payment));

      expect(await handleExpressPaymentWebhook(molliePayment({ status: 'pending' }))).toBe(true);
      expect(updatePayment).not.toHaveBeenCalled();
      expect(updateCart).not.toHaveBeenCalled();
    });

    it('should book the payment when another Mollie payment of the payment is only pending', async () => {
      const payment = ctPayment({ sctm_express_session_response: storedSession() }, {
        transactions: [{ type: 'Charge', state: 'Pending', interactionId: 'tr_redirect' }],
      } as unknown as Partial<Payment>);
      (getPaymentById as jest.Mock).mockReturnValue(Promise.resolve(payment));
      (findCartWithPayments as jest.Mock).mockReturnValue(Promise.resolve(cart));
      (updateCart as jest.Mock).mockReturnValue(
        Promise.resolve({ ...cart, totalPrice: { currencyCode: 'EUR', centAmount: 1495 } }),
      );

      expect(await handleExpressPaymentWebhook(molliePayment())).toBe(true);
      const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
      expect(actions.at(-1)).toMatchObject({
        action: 'addTransaction',
        transaction: { type: 'Charge', state: 'Success', interactionId: 'tr_123' },
      });
    });

    describe('getDuplicatePaymentFlag', () => {
      const paidPayment = (overrides: Record<string, unknown> = {}) =>
        ctPayment({}, {
          transactions: [
            { type: 'Charge', state: 'Success', interactionId: 'tr_express' },
            { type: 'Charge', state: 'Pending', interactionId: 'tr_123' },
          ],
          ...overrides,
        } as unknown as Partial<Payment>);

      it('should flag a payment that is paid after another one', async () => {
        const actions = await getDuplicatePaymentFlag(paidPayment(), molliePayment());

        expect(actions).toHaveLength(1);
        expect(actions[0]).toMatchObject({ fields: { sctm_action_type: 'expressDuplicatePayment' } });
        expect(JSON.parse((actions[0] as any).fields.sctm_response)).toMatchObject({ paidInteractionId: 'tr_express' });
      });

      it.each(['pending', 'open', 'failed', 'expired', 'canceled'])(
        'should not flag a payment in status %s',
        async (status) => {
          expect(await getDuplicatePaymentFlag(paidPayment(), molliePayment({ status }))).toEqual([]);
          expect(findCartWithPayments).not.toHaveBeenCalled();
        },
      );

      it('should not flag the capture of the same Mollie payment', async () => {
        const payment = ctPayment({}, {
          transactions: [
            { type: 'Authorization', state: 'Success', interactionId: 'tr_123' },
            { type: 'Charge', state: 'Success', interactionId: 'tr_123' },
          ],
        } as unknown as Partial<Payment>);

        expect(await getDuplicatePaymentFlag(payment, molliePayment())).toEqual([]);
        expect(findCartWithPayments).not.toHaveBeenCalled();
      });

      it('should flag a payment paid after another payment of the cart', async () => {
        (findCartWithPayments as jest.Mock).mockReturnValue(
          Promise.resolve({
            ...cart,
            paymentInfo: {
              payments: [
                { id: 'payment-id', obj: { id: 'payment-id', transactions: [] } },
                {
                  id: 'express-payment',
                  obj: {
                    id: 'express-payment',
                    transactions: [{ type: 'Charge', state: 'Success', interactionId: 'tr_express' }],
                  },
                },
              ],
            },
          }),
        );
        const payment = ctPayment({}, {
          transactions: [{ type: 'Charge', state: 'Pending', interactionId: 'tr_123' }],
        } as unknown as Partial<Payment>);

        const actions = await getDuplicatePaymentFlag(payment, molliePayment());

        expect(findCartWithPayments).toHaveBeenCalledWith('payment-id');
        expect(JSON.parse((actions[0] as any).fields.sctm_response)).toMatchObject({
          paidInteractionId: 'tr_express',
          paidCtPaymentId: 'express-payment',
        });
      });

      it('should not flag a payment that is on no cart', async () => {
        const payment = ctPayment({}, {
          transactions: [{ type: 'Charge', state: 'Pending', interactionId: 'tr_123' }],
        } as unknown as Partial<Payment>);

        expect(await getDuplicatePaymentFlag(payment, molliePayment())).toEqual([]);
      });

      it('should not flag a payment twice', async () => {
        const payment = paidPayment({
          interfaceInteractions: [
            {
              fields: {
                sctm_action_type: 'expressDuplicatePayment',
                sctm_request: JSON.stringify({ molliePaymentId: 'tr_123' }),
              },
            },
          ],
        });

        expect(await getDuplicatePaymentFlag(payment, molliePayment())).toEqual([]);
      });
    });

    it('should book and flag a payment paid after another payment of the cart, without write back', async () => {
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(ctPayment({ sctm_express_session_response: storedSession() })),
      );
      (findCartWithPayments as jest.Mock).mockReturnValue(
        Promise.resolve({
          ...cart,
          paymentInfo: {
            payments: [
              {
                id: 'redirect-payment',
                obj: {
                  id: 'redirect-payment',
                  transactions: [{ type: 'Charge', state: 'Success', interactionId: 'tr_redirect' }],
                },
              },
            ],
          },
        }),
      );

      expect(await handleExpressPaymentWebhook(molliePayment())).toBe(true);

      expect(updateCart).not.toHaveBeenCalled();
      const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
      expect(actions[0]).toMatchObject({ fields: { sctm_action_type: 'expressDuplicatePayment' } });
      expect(JSON.parse(actions[0].fields.sctm_response)).toMatchObject({
        paidInteractionId: 'tr_redirect',
        paidCtPaymentId: 'redirect-payment',
      });
      expect(actions.at(-1)).toMatchObject({
        action: 'addTransaction',
        transaction: { type: 'Charge', state: 'Success', interactionId: 'tr_123' },
      });
    });

    it('should remove the Mollie surcharge of another attempt with the customer data', async () => {
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(ctPayment({ sctm_express_session_response: storedSession() })),
      );
      (findCartWithPayments as jest.Mock).mockReturnValue(
        Promise.resolve({
          ...cart,
          customLineItems: [{ id: 'surcharge-id', key: 'mollie-surcharge-line-item', totalPrice: { centAmount: 29 } }],
        }),
      );
      (updateCart as jest.Mock).mockReturnValue(
        Promise.resolve({ ...cart, totalPrice: { currencyCode: 'EUR', centAmount: 1495 } }),
      );

      await handleExpressPaymentWebhook(molliePayment());

      expect((updateCart as jest.Mock).mock.calls[0][1]).toContainEqual({
        action: 'removeCustomLineItem',
        customLineItemId: 'surcharge-id',
      });
    });

    it('should flag the write back and still book the payment when the payment is on no cart', async () => {
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(ctPayment({ sctm_express_session_response: storedSession() })),
      );

      expect(await handleExpressPaymentWebhook(molliePayment())).toBe(true);

      const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
      expect(actions[0]).toMatchObject({ fields: { sctm_action_type: 'expressWriteBackFailed' } });
      expect(actions.at(-1)).toMatchObject({ action: 'addTransaction' });
    });

    it('should write back to the cart, then add the transaction and paid amount', async () => {
      const payment = ctPayment({ sctm_express_session_response: storedSession() });
      (getPaymentById as jest.Mock).mockReturnValue(Promise.resolve(payment));
      (findCartWithPayments as jest.Mock).mockReturnValue(Promise.resolve(cart));
      (updateCart as jest.Mock).mockReturnValue(
        Promise.resolve({ ...cart, totalPrice: { currencyCode: 'EUR', centAmount: 1495 } }),
      );

      const result = await handleExpressPaymentWebhook(molliePayment());

      expect(result).toBe(true);
      expect(updateCart).toHaveBeenCalledTimes(2);
      const customerDataActions = (updateCart as jest.Mock).mock.calls[0][1] as any[];
      expect(customerDataActions.map((action) => action.action)).toEqual([
        'setCustomerEmail',
        'setShippingAddress',
        'setBillingAddress',
      ]);
      expect(customerDataActions[2].address).toMatchObject({ streetName: 'Street 1', email: 'shopper@example.com' });
      expect((updateCart as jest.Mock).mock.calls[1][1]).toEqual([
        { action: 'setShippingMethod', shippingMethod: { typeId: 'shipping-method', key: 'standard' } },
      ]);

      expect(updatePayment).toHaveBeenCalledWith(payment, [
        { action: 'changeAmountPlanned', amount: { centAmount: 1495, currencyCode: 'EUR' } },
        { action: 'setMethodInfoMethod', method: 'googlepay' },
        {
          action: 'addTransaction',
          transaction: {
            type: 'Charge',
            amount: { centAmount: 1495, currencyCode: 'EUR' },
            state: 'Success',
            interactionId: 'tr_123',
            timestamp: '2026-12-02T10:05:00+00:00',
          },
        },
      ]);
      expect(JSON.stringify((updatePayment as jest.Mock).mock.calls)).not.toContain('1234');
    });

    it('should flag a cart total that differs from the paid amount', async () => {
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(ctPayment({ sctm_express_session_response: storedSession() })),
      );
      (findCartWithPayments as jest.Mock).mockReturnValue(Promise.resolve(cart));
      (updateCart as jest.Mock).mockReturnValue(
        Promise.resolve({ ...cart, totalPrice: { currencyCode: 'EUR', centAmount: 1595 } }),
      );

      await handleExpressPaymentWebhook(molliePayment());

      const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
      expect(actions[0]).toMatchObject({ fields: { sctm_action_type: 'expressAmountMismatch' } });
      expect(actions[actions.length - 1].action).toBe('addTransaction');
    });

    it('should skip the shipping method and still add the transaction when the customer data update fails', async () => {
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(ctPayment({ sctm_express_session_response: storedSession() })),
      );
      (findCartWithPayments as jest.Mock).mockReturnValue(Promise.resolve(cart));
      (updateCart as jest.Mock).mockReturnValue(Promise.reject(new Error('InvalidOperation')));

      const result = await handleExpressPaymentWebhook(molliePayment());

      expect(result).toBe(true);
      expect(updateCart).toHaveBeenCalledTimes(1);
      const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
      expect(actions[0]).toMatchObject({ fields: { sctm_action_type: 'expressWriteBackFailed' } });
      expect(JSON.parse(actions[0].fields.sctm_response)).toEqual({ step: 'customerData', error: 'InvalidOperation' });
      expect(actions.filter((action) => action.action === 'addInterfaceInteraction')).toHaveLength(1);
      expect(actions[actions.length - 1].action).toBe('addTransaction');
    });

    it('should keep the customer data and flag only the shipping method when setShippingMethod fails', async () => {
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(ctPayment({ sctm_express_session_response: storedSession() })),
      );
      (findCartWithPayments as jest.Mock).mockReturnValue(Promise.resolve(cart));
      (updateCart as jest.Mock)
        .mockReturnValueOnce(Promise.resolve({ ...cart, version: 2 }))
        .mockReturnValueOnce(Promise.reject(new Error('Multiple shipping mode')));

      const result = await handleExpressPaymentWebhook(molliePayment());

      expect(result).toBe(true);
      expect(updateCart).toHaveBeenCalledTimes(2);
      expect((updateCart as jest.Mock).mock.calls[1][0]).toMatchObject({ version: 2 });

      const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
      expect(actions[0]).toMatchObject({ fields: { sctm_action_type: 'expressWriteBackFailed' } });
      expect(JSON.parse(actions[0].fields.sctm_response)).toEqual({
        step: 'shippingMethod',
        error: 'Multiple shipping mode',
      });
      // Without shipping the cart total (10.00) differs from the paid amount (14.95).
      expect(actions[1]).toMatchObject({ fields: { sctm_action_type: 'expressAmountMismatch' } });
      expect(actions[actions.length - 1].action).toBe('addTransaction');
    });

    it('should flag the shipping method step when the line references cannot be read', async () => {
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(ctPayment({ sctm_express_session_response: storedSession() })),
      );
      (findCartWithPayments as jest.Mock).mockReturnValue(Promise.resolve(cart));
      (updateCart as jest.Mock).mockReturnValue(Promise.resolve({ ...cart, version: 2 }));
      (getPaymentLineReferences as jest.Mock).mockReturnValue(Promise.reject(new Error('read failed')));

      expect(await handleExpressPaymentWebhook(molliePayment())).toBe(true);
      expect(getPaymentLineReferences).toHaveBeenCalledWith('tr_123');
      expect(updateCart).toHaveBeenCalledTimes(1);

      const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
      expect(actions[0]).toMatchObject({ fields: { sctm_action_type: 'expressWriteBackFailed' } });
      expect(JSON.parse(actions[0].fields.sctm_response)).toEqual({ step: 'shippingMethod', error: 'read failed' });
      expect(actions[actions.length - 1].action).toBe('addTransaction');
    });

    it('should send a single update without shipping_fee line', async () => {
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(ctPayment({ sctm_express_session_response: storedSession() })),
      );
      (findCartWithPayments as jest.Mock).mockReturnValue(Promise.resolve(cart));
      (updateCart as jest.Mock).mockReturnValue(Promise.resolve(cart));

      await handleExpressPaymentWebhook(molliePayment({ amount: { currency: 'EUR', value: '10.00' }, lines: [] }));

      expect(updateCart).toHaveBeenCalledTimes(1);
      expect(getPaymentLineReferences).not.toHaveBeenCalled();
      const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
      expect(actions.some((action) => action.action === 'addInterfaceInteraction')).toBe(false);
    });

    it('should not write back an ordered cart', async () => {
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(ctPayment({ sctm_express_session_response: storedSession() })),
      );
      (findCartWithPayments as jest.Mock).mockReturnValue(Promise.resolve({ ...cart, cartState: 'Ordered' }));

      await handleExpressPaymentWebhook(molliePayment());

      expect(updateCart).not.toHaveBeenCalled();
      const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
      expect(actions[0]).toMatchObject({ fields: { sctm_action_type: 'expressWriteBackFailed' } });
    });

    it('should add a failed transaction without write back for failed payments', async () => {
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(ctPayment({ sctm_express_session_response: storedSession() })),
      );

      await handleExpressPaymentWebhook(
        molliePayment({ status: 'failed', amount: { currency: 'EUR', value: '10.00' }, method: 'paypal', details: {} }),
      );

      expect(updateCart).not.toHaveBeenCalled();
      expect(updatePayment).toHaveBeenCalledWith(expect.anything(), [
        { action: 'setMethodInfoMethod', method: 'paypal' },
        {
          action: 'addTransaction',
          transaction: expect.objectContaining({ type: 'Charge', state: 'Failure', interactionId: 'tr_123' }),
        },
      ]);
    });

    it.each([['open'], ['pending']])('should book status %s as Pending, never as Initial', async (status) => {
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(ctPayment({ sctm_express_session_response: storedSession() })),
      );
      (findCartWithPayments as jest.Mock).mockReturnValue(Promise.resolve(cart));
      (updateCart as jest.Mock).mockReturnValue(
        Promise.resolve({ ...cart, totalPrice: { currencyCode: 'EUR', centAmount: 1495 } }),
      );

      await handleExpressPaymentWebhook(molliePayment({ status }));

      const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
      expect(actions[actions.length - 1].transaction).toMatchObject({ type: 'Charge', state: 'Pending' });
    });

    it('should add an authorization for manual capture', async () => {
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(ctPayment({ sctm_express_session_response: storedSession() })),
      );
      (findCartWithPayments as jest.Mock).mockReturnValue(Promise.resolve(cart));
      (updateCart as jest.Mock).mockReturnValue(
        Promise.resolve({ ...cart, totalPrice: { currencyCode: 'EUR', centAmount: 1495 } }),
      );

      await handleExpressPaymentWebhook(molliePayment({ status: 'authorized', captureMode: 'manual' }));

      const actions = (updatePayment as jest.Mock).mock.calls[0][1] as any[];
      expect(actions[actions.length - 1].transaction).toMatchObject({ type: 'Authorization', state: 'Success' });
    });
  });

  describe('handleExpressShippingCallback', () => {
    const paymentId = '11111111-2222-4333-8444-555555555555';
    const body = {
      event: 'shipping-address-changed',
      sessionId: 'sess_current',
      shippingAddress: { country: 'DE', region: '', city: 'City', postalCode: '12345' },
    };

    const shippingMethod = {
      id: 'sm-id',
      key: 'standard',
      name: 'Standard',
      taxCategory: {
        typeId: 'tax-category',
        id: 'tax-id',
        obj: { id: 'tax-id', rates: [{ country: 'DE', amount: 0.19, includedInPrice: true }] },
      },
      zoneRates: [
        {
          shippingRates: [
            { isMatching: true, price: { currencyCode: 'EUR', centAmount: 495, fractionDigits: 2 }, tiers: [] },
          ],
        },
      ],
    };

    const withTaxRates = (rates: unknown[]) => ({
      ...shippingMethod,
      taxCategory: { typeId: 'tax-category', id: 'tax-id', obj: { id: 'tax-id', rates } },
    });

    const setup = (session = storedSession(), cartOverrides: Record<string, unknown> = {}) => {
      (getPaymentById as jest.Mock).mockReturnValue(
        Promise.resolve(ctPayment({ sctm_express_session_response: session })),
      );
      (getCartFromPayment as jest.Mock).mockReturnValue(
        Promise.resolve({ ...cart, taxMode: 'Platform', taxRoundingMode: 'HalfEven', ...cartOverrides }),
      );
    };

    const optionValues = (result: Awaited<ReturnType<typeof handleExpressShippingCallback>>) =>
      result.statusCode === 200 ? result.body.options.map((option) => option.amount.value) : result;

    it('should return the shipping methods matching cart and country as options', async () => {
      setup();
      (getShippingMethodsMatchingCartLocation as jest.Mock).mockReturnValue(Promise.resolve([shippingMethod]));

      const result = await handleExpressShippingCallback(body, paymentId, callbackToken);

      expect(getPaymentById).toHaveBeenCalledWith(paymentId);
      expect(getShippingMethodsMatchingCartLocation).toHaveBeenCalledWith('cart-id', 'DE');
      expect(result).toEqual({
        statusCode: 200,
        body: {
          options: [{ reference: 'key:standard', description: 'Standard', amount: { currency: 'EUR', value: '4.95' } }],
        },
      });
      expect(updateCart).not.toHaveBeenCalled();
    });

    it('should not offer methods with a net tax rate for the country', async () => {
      setup();
      (getShippingMethodsMatchingCartLocation as jest.Mock).mockReturnValue(
        Promise.resolve([
          { ...withTaxRates([{ country: 'DE', amount: 0.19, includedInPrice: false }]), id: 'sm-net', key: 'net' },
          shippingMethod,
        ]),
      );

      const result = await handleExpressShippingCallback(body, paymentId, callbackToken);

      expect(result.statusCode === 200 && result.body.options.map((option) => option.reference)).toEqual([
        'key:standard',
      ]);
    });

    it('should use the configured price when the tax category is not expanded', async () => {
      setup();
      (getShippingMethodsMatchingCartLocation as jest.Mock).mockReturnValue(
        Promise.resolve([{ ...shippingMethod, taxCategory: { typeId: 'tax-category', id: 'tax-id' } }]),
      );

      expect(optionValues(await handleExpressShippingCallback(body, paymentId, callbackToken))).toEqual(['4.95']);
    });

    it('should not calculate taxes for carts with external or disabled tax mode', async () => {
      setup(storedSession(), { taxMode: 'External' });
      (getShippingMethodsMatchingCartLocation as jest.Mock).mockReturnValue(
        Promise.resolve([withTaxRates([{ country: 'DE', amount: 0.19, includedInPrice: false }])]),
      );

      expect(optionValues(await handleExpressShippingCallback(body, paymentId, callbackToken))).toEqual(['4.95']);
    });

    it('should skip methods without a tax rate for the country or without a price for the cart', async () => {
      setup();
      (getShippingMethodsMatchingCartLocation as jest.Mock).mockReturnValue(
        Promise.resolve([
          withTaxRates([]),
          {
            ...shippingMethod,
            id: 'sm-no-match',
            zoneRates: [
              { shippingRates: [{ isMatching: false, price: { currencyCode: 'EUR', centAmount: 1 }, tiers: [] }] },
            ],
          },
        ]),
      );

      expect(await handleExpressShippingCallback(body, paymentId, callbackToken)).toEqual({
        statusCode: 422,
        body: {
          type: 'https://docs.mollie.com/reference/errors/unsupported-address',
          status: 422,
          detail: 'No shipping method available for DE',
        },
      });
    });

    it('should match by country only, not by region', async () => {
      setup();
      (getShippingMethodsMatchingCartLocation as jest.Mock).mockReturnValue(Promise.resolve([]));

      await handleExpressShippingCallback(
        { ...body, shippingAddress: { ...body.shippingAddress, region: ' NRW ' } },
        paymentId,
        callbackToken,
      );

      expect(getShippingMethodsMatchingCartLocation).toHaveBeenCalledTimes(1);
      expect(getShippingMethodsMatchingCartLocation).toHaveBeenCalledWith('cart-id', 'DE');
    });

    it('should answer 422 when no method ships to the address', async () => {
      setup();
      (getShippingMethodsMatchingCartLocation as jest.Mock).mockReturnValue(Promise.resolve([]));

      expect(await handleExpressShippingCallback(body, paymentId, callbackToken)).toEqual({
        statusCode: 422,
        body: {
          type: 'https://docs.mollie.com/reference/errors/unsupported-address',
          status: 422,
          detail: 'No shipping method available for DE',
        },
      });
    });

    it('should reject an invalid payload', async () => {
      await expect(
        handleExpressShippingCallback({ ...body, event: 'x' }, paymentId, callbackToken),
      ).rejects.toMatchObject({
        statusCode: 400,
      });
      expect(getPaymentById).not.toHaveBeenCalled();
    });

    it.each([
      ['a wrong token', 'd'.repeat(64), storedSession()],
      ['a missing token', undefined, storedSession()],
      ['a session without dynamic shipping', callbackToken, storedSession({ shipping: 'none' })],
      ['an outdated session', callbackToken, storedSession({ sessionId: 'sess_other' })],
    ])('should reject %s', async (_, token, session) => {
      setup(session);

      await expect(handleExpressShippingCallback(body, paymentId, token)).rejects.toMatchObject({ statusCode: 404 });
      expect(getShippingMethodsMatchingCartLocation).not.toHaveBeenCalled();
    });

    it('should reject an unknown payment', async () => {
      (getPaymentById as jest.Mock).mockReturnValue(Promise.resolve(undefined));

      await expect(handleExpressShippingCallback(body, paymentId, callbackToken)).rejects.toMatchObject({
        statusCode: 404,
      });
    });

    it.each([['payment-id'], [undefined], [['11111111-2222-4333-8444-555555555555']]])(
      'should reject the payment id %p without a lookup',
      async (invalidId) => {
        await expect(handleExpressShippingCallback(body, invalidId, callbackToken)).rejects.toMatchObject({
          statusCode: 404,
        });
        expect(getPaymentById).not.toHaveBeenCalled();
      },
    );
  });
});
