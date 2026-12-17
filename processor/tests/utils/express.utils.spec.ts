import { describe, expect, it } from '@jest/globals';
import { Cart, Payment, ShippingMethod, ShippingRate, TaxCategory } from '@commercetools/platform-sdk';
import {
  createExpressLines,
  createMollieSessionParams,
  createSessionFingerprint,
  createShippingCallbackUrl,
  findShippingTaxRate,
  getCartValueCentAmount,
  getExpressAmount,
  getExpressAddresses,
  getMatchingShippingRate,
  getShippingRateCentAmount,
  hashCallbackToken,
  isExpressSessionMetadata,
  isValidCallbackToken,
  isValidCTId,
  isValidShippingCallbackRequest,
  mapShippingMethodToOption,
  parseExpressSessionRequest,
  parseShippingReference,
} from '../../src/utils/express.utils';
import { ExpressSessionRequest } from '../../src/types/express.types';

const line = {
  type: 'physical',
  description: 'Artikel',
  quantity: 1,
  unitPrice: { currency: 'EUR', value: '10.00' },
  totalAmount: { currency: 'EUR', value: '10.00' },
  sku: 'SKU-1',
};

const lineItem = (overrides: Record<string, unknown> = {}) => ({
  name: { en: 'Item', de: 'Artikel' },
  quantity: 1,
  price: { value: { centAmount: 1000 } },
  totalPrice: { centAmount: 1000 },
  variant: { sku: 'SKU-1' },
  ...overrides,
});

const validRequest: ExpressSessionRequest = {
  description: 'Order 1',
  redirectUrl: 'https://shop.test/return',
};

const paymentWithRequest = (request: unknown): Payment =>
  ({
    id: 'payment-id',
    amountPlanned: { type: 'centPrecision', currencyCode: 'EUR', centAmount: 1000, fractionDigits: 2 },
    custom: { fields: { sctm_express_session_request: JSON.stringify(request) } },
  }) as unknown as Payment;

const cart = (overrides: Partial<Cart> = {}): Cart =>
  ({
    id: 'cart-id',
    locale: 'de',
    lineItems: [lineItem()],
    customLineItems: [],
    totalPrice: { currencyCode: 'EUR', centAmount: 1000, fractionDigits: 2 },
    ...overrides,
  }) as unknown as Cart;

const shippingMethod = (rate: Record<string, unknown>, overrides: Partial<ShippingMethod> = {}): ShippingMethod =>
  ({
    id: 'sm-id',
    key: 'standard',
    name: 'Standard',
    localizedName: { de: 'Standardversand', en: 'Standard shipping' },
    zoneRates: [
      {
        shippingRates: [
          {
            isMatching: true,
            price: { currencyCode: 'EUR', centAmount: 495, fractionDigits: 2 },
            tiers: [],
            ...rate,
          },
        ],
      },
    ],
    ...overrides,
  }) as unknown as ShippingMethod;

describe('Test express.utils.ts', () => {
  describe('parseExpressSessionRequest', () => {
    it('should return a valid request', () => {
      expect(parseExpressSessionRequest(paymentWithRequest(validRequest))).toEqual(validRequest);
    });

    it.each([
      [{ ...validRequest, description: '' }, 'description is required'],
      [{ ...validRequest, redirectUrl: 'javascript:alert(1)' }, 'redirectUrl must be a valid URL'],
      [{ ...validRequest, shipping: 'fixed' }, 'shipping must be "none" or "dynamic"'],
      [{ ...validRequest, requiredCustomerDetails: ['phone'] }, 'requiredCustomerDetails may only contain'],
    ])('should reject invalid requests', (request, message) => {
      expect(() => parseExpressSessionRequest(paymentWithRequest(request))).toThrow(message);
    });
  });

  describe('createMollieSessionParams', () => {
    const options = { webhookUrl: 'https://processor.test/webhook', sessionRef: 'ref-1' };

    it('should build the session from the cart and add metadata the shop cannot override', () => {
      const params = createMollieSessionParams(
        paymentWithRequest(validRequest),
        cart(),
        { ...validRequest, metadata: { orderNumber: '42', ctPaymentId: 'forged' } },
        options,
      );

      expect(params).toEqual({
        amount: { currency: 'EUR', value: '10.00' },
        description: 'Order 1',
        redirectUrl: 'https://shop.test/return',
        lines: [line],
        metadata: { orderNumber: '42', ctPaymentId: 'payment-id', ctCartId: 'cart-id', sessionRef: 'ref-1' },
        payment: { webhookUrl: 'https://processor.test/webhook' },
        requiredCustomerDetails: ['email', 'billing-address', 'shipping-address'],
      });
    });

    it('should add the shipping of the cart as line without dynamic shipping', () => {
      const params = createMollieSessionParams(
        paymentWithRequest(validRequest),
        cart({
          totalPrice: { currencyCode: 'EUR', centAmount: 1495, fractionDigits: 2 },
          shippingInfo: { shippingMethodName: 'Standard', price: { centAmount: 495 } },
        } as unknown as Partial<Cart>),
        validRequest,
        options,
      );

      expect(params.amount).toEqual({ currency: 'EUR', value: '14.95' });
      expect(params.lines?.at(-1)).toEqual({
        type: 'shipping_fee',
        description: 'Standard',
        quantity: 1,
        unitPrice: { currency: 'EUR', value: '4.95' },
        totalAmount: { currency: 'EUR', value: '4.95' },
      });
      expect(params.shipping).toBeUndefined();
    });

    it('should set the callback URL and no shipping line with dynamic shipping', () => {
      const params = createMollieSessionParams(
        paymentWithRequest(validRequest),
        cart({
          totalPrice: { currencyCode: 'EUR', centAmount: 1495, fractionDigits: 2 },
          shippingInfo: { shippingMethodName: 'Standard', price: { centAmount: 495 } },
        } as unknown as Partial<Cart>),
        validRequest,
        { ...options, callbackUrl: 'https://processor.test/express/shipping-options?ref=abc' },
      );

      expect(params.amount).toEqual({ currency: 'EUR', value: '10.00' });
      expect(params.lines).toEqual([line]);
      expect(params.shipping).toEqual({ callbackUrl: 'https://processor.test/express/shipping-options?ref=abc' });
    });

    it('should reject a cart whose lines do not add up to the total', () => {
      expect(() =>
        createMollieSessionParams(
          paymentWithRequest(validRequest),
          cart({
            totalPrice: { currencyCode: 'EUR', centAmount: 1200, fractionDigits: 2 },
          } as unknown as Partial<Cart>),
          validRequest,
          options,
        ),
      ).toThrow('Cart lines do not add up to the cart total');
    });
  });

  describe('createExpressLines', () => {
    it('should map line items with product discounts as discountAmount', () => {
      const lines = createExpressLines(
        cart({
          lineItems: [
            lineItem({
              quantity: 3,
              totalPrice: { centAmount: 2700 },
              variant: { images: [{ url: 'https://img.test/1.jpg' }] },
            }),
          ],
        } as unknown as Partial<Cart>),
        false,
      );

      expect(lines).toEqual([
        {
          type: 'physical',
          description: 'Artikel',
          quantity: 3,
          unitPrice: { currency: 'EUR', value: '10.00' },
          discountAmount: { currency: 'EUR', value: '3.00' },
          totalAmount: { currency: 'EUR', value: '27.00' },
          imageUrl: 'https://img.test/1.jpg',
        },
      ]);
    });

    it('should add custom line items without the Mollie surcharge and the discount on the total price', () => {
      const lines = createExpressLines(
        cart({
          customLineItems: [
            {
              key: 'mollie-surcharge-line-item',
              name: { en: 'Surcharge' },
              quantity: 1,
              money: { centAmount: 29 },
              totalPrice: { centAmount: 29 },
            },
            { name: { en: 'Gift wrap' }, quantity: 1, money: { centAmount: 300 }, totalPrice: { centAmount: 300 } },
            { name: { en: 'Voucher' }, quantity: 1, money: { centAmount: -500 }, totalPrice: { centAmount: -500 } },
          ],
          discountOnTotalPrice: { discountedAmount: { centAmount: 100 } },
        } as unknown as Partial<Cart>),
        false,
      );

      expect(lines.slice(1)).toEqual([
        {
          type: 'physical',
          description: 'Gift wrap',
          quantity: 1,
          unitPrice: { currency: 'EUR', value: '3.00' },
          totalAmount: { currency: 'EUR', value: '3.00' },
        },
        {
          type: 'discount',
          description: 'Voucher',
          quantity: 1,
          unitPrice: { currency: 'EUR', value: '-5.00' },
          totalAmount: { currency: 'EUR', value: '-5.00' },
        },
        {
          type: 'discount',
          description: 'Discount amount',
          quantity: 1,
          unitPrice: { currency: 'EUR', value: '-1.00' },
          totalAmount: { currency: 'EUR', value: '-1.00' },
        },
      ]);
    });

    it('should use the total as single unit when it exceeds price times quantity', () => {
      const [line] = createExpressLines(
        cart({ lineItems: [lineItem({ quantity: 2, totalPrice: { centAmount: 2100 } })] } as unknown as Partial<Cart>),
        false,
      );

      expect(line).toMatchObject({
        quantity: 1,
        unitPrice: { currency: 'EUR', value: '21.00' },
        totalAmount: { currency: 'EUR', value: '21.00' },
      });
    });
  });

  describe('callback token', () => {
    const token = 'a'.repeat(64);

    it('should build the callback URL on the extension origin', () => {
      expect(createShippingCallbackUrl('https://processor.test/processor', 'payment-id', token)).toBe(
        `https://processor.test/express/shipping-options?payment=payment-id&ref=${token}`,
      );
    });

    it('should accept commercetools ids only', () => {
      expect(isValidCTId('11111111-2222-4333-8444-555555555555')).toBe(true);
      expect(isValidCTId('payment-id')).toBe(false);
      expect(isValidCTId('11111111-2222-4333-8444-555555555555") or (id="x')).toBe(false);
      expect(isValidCTId(['11111111-2222-4333-8444-555555555555'])).toBe(false);
    });

    it('should accept the matching token only', () => {
      const hash = hashCallbackToken(token);

      expect(isValidCallbackToken(token, hash)).toBe(true);
      expect(isValidCallbackToken('b'.repeat(64), hash)).toBe(false);
      expect(isValidCallbackToken('short', hash)).toBe(false);
      expect(isValidCallbackToken(undefined, hash)).toBe(false);
      expect(isValidCallbackToken(token, undefined)).toBe(false);
    });
  });

  describe('isExpressSessionMetadata', () => {
    it('should require ctPaymentId and sessionRef', () => {
      expect(isExpressSessionMetadata({ ctPaymentId: 'p', ctCartId: 'c', sessionRef: 'r' })).toBe(true);
      expect(isExpressSessionMetadata({ ctPaymentId: 'p' })).toBe(false);
      expect(isExpressSessionMetadata(null)).toBe(false);
      expect(isExpressSessionMetadata('text')).toBe(false);
    });
  });

  describe('getExpressAddresses', () => {
    const shippingAddress = {
      givenName: 'Given',
      familyName: 'Family',
      streetAndNumber: 'Street 1',
      postalCode: '12345',
      city: 'City',
      country: 'DE',
    };

    it('should use the shipping address as billing address when only the email is sent (PayPal)', () => {
      const result = getExpressAddresses({ email: 'shopper@example.com' }, shippingAddress);

      expect(result.email).toBe('shopper@example.com');
      expect(result.shipping).toEqual({
        country: 'DE',
        firstName: 'Given',
        lastName: 'Family',
        streetName: 'Street 1',
        postalCode: '12345',
        city: 'City',
      });
      expect(result.billing).toEqual({ ...result.shipping, email: 'shopper@example.com' });
    });

    it('should keep the region but not set state', () => {
      const result = getExpressAddresses(undefined, { ...shippingAddress, country: 'US', region: 'CO' });

      expect(result.shipping).toMatchObject({ country: 'US', region: 'CO' });
      expect(result.shipping).not.toHaveProperty('state');
    });

    it('should use the full billing address when sent (Google Pay)', () => {
      const billingAddress = { ...shippingAddress, streetAndNumber: 'Other 2', email: 'shopper@example.com' };
      const result = getExpressAddresses(billingAddress, shippingAddress);

      expect(result.billing?.streetName).toBe('Other 2');
      expect(result.shipping?.streetName).toBe('Street 1');
    });

    it('should return no addresses without street data', () => {
      expect(getExpressAddresses(undefined, undefined)).toEqual({
        email: undefined,
        billing: undefined,
        shipping: undefined,
      });
    });
  });

  describe('parseShippingReference', () => {
    it('should parse key and id references', () => {
      expect(parseShippingReference('key:standard')).toEqual({ key: 'standard' });
      expect(parseShippingReference('id:abc')).toEqual({ id: 'abc' });
      expect(parseShippingReference('other')).toBeUndefined();
      expect(parseShippingReference(undefined)).toBeUndefined();
    });
  });

  describe('isValidShippingCallbackRequest', () => {
    const body = {
      event: 'shipping-address-changed',
      sessionId: 'sess_abc123',
      shippingAddress: { country: 'DE', region: '', city: 'City', postalCode: '12345' },
    };

    it('should accept the documented payload', () => {
      expect(isValidShippingCallbackRequest(body)).toBe(true);
    });

    it.each([
      { ...body, event: 'other' },
      { ...body, sessionId: 'sess_") or (id="x' },
      { ...body, shippingAddress: { country: 'Germany' } },
      { ...body, shippingAddress: { country: 'DE', region: 42 } },
      null,
    ])('should reject invalid payloads', (invalid) => {
      expect(isValidShippingCallbackRequest(invalid)).toBe(false);
    });
  });

  describe('getCartValueCentAmount', () => {
    it('should sum line item and custom line item prices', () => {
      expect(
        getCartValueCentAmount(
          cart({
            lineItems: [{ totalPrice: { centAmount: 1700 } }, { totalPrice: { centAmount: 300 } }],
            customLineItems: [{ totalPrice: { centAmount: 250 } }],
          } as unknown as Partial<Cart>),
        ),
      ).toBe(2250);
    });

    it('should ignore discounts on the total price and shipping costs', () => {
      expect(
        getCartValueCentAmount(
          cart({
            lineItems: [{ totalPrice: { centAmount: 5200 } }],
            totalPrice: { currencyCode: 'EUR', centAmount: 5195 },
            shippingInfo: { price: { centAmount: 495 } },
          } as unknown as Partial<Cart>),
        ),
      ).toBe(5200);
    });

    it('should leave out the Mollie surcharge', () => {
      expect(
        getCartValueCentAmount(
          cart({
            lineItems: [{ totalPrice: { centAmount: 5000 } }],
            customLineItems: [{ key: 'mollie-surcharge-line-item', totalPrice: { centAmount: 29 } }],
          } as unknown as Partial<Cart>),
        ),
      ).toBe(5000);
    });
  });

  describe('getExpressAmount', () => {
    const surchargedCart = () =>
      cart({
        customLineItems: [{ key: 'mollie-surcharge-line-item', totalPrice: { centAmount: 29 } }],
        totalPrice: { type: 'centPrecision', currencyCode: 'EUR', centAmount: 1524, fractionDigits: 2 },
        shippingInfo: {
          price: { centAmount: 595 },
          discountedPrice: { value: { centAmount: 495 } },
        },
      } as unknown as Partial<Cart>);

    it('should take the cart total without the Mollie surcharge', () => {
      expect(getExpressAmount(surchargedCart(), false)).toEqual({
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 1495,
        fractionDigits: 2,
      });
    });

    it('should leave out the (discounted) shipping price with dynamic shipping', () => {
      expect(getExpressAmount(surchargedCart(), true).centAmount).toBe(1000);
    });

    it('should keep the total without shipping info', () => {
      expect(
        getExpressAmount(
          cart({
            totalPrice: { currencyCode: 'EUR', centAmount: 1000, fractionDigits: 2 },
          } as unknown as Partial<Cart>),
          true,
        ).centAmount,
      ).toBe(1000);
    });
  });

  describe('getMatchingShippingRate', () => {
    it('should return the matching rate', () => {
      expect(getMatchingShippingRate(shippingMethod({}))?.price.centAmount).toBe(495);
    });

    it('should return undefined without a matching rate', () => {
      expect(getMatchingShippingRate(shippingMethod({ isMatching: false }))).toBeUndefined();
    });
  });

  describe('getShippingRateCentAmount', () => {
    const rate = (overrides: Record<string, unknown>): ShippingRate =>
      ({
        price: { currencyCode: 'EUR', centAmount: 500, fractionDigits: 2 },
        tiers: [],
        ...overrides,
      }) as unknown as ShippingRate;

    it('should return the rate price without matching tier', () => {
      expect(
        getShippingRateCentAmount(
          rate({
            tiers: [{ type: 'CartValue', minimumCentAmount: 2000, price: { centAmount: 200 }, isMatching: false }],
          }),
          1050,
        ),
      ).toBe(500);
    });

    it('should return the price of the tier commercetools marked as matching', () => {
      expect(
        getShippingRateCentAmount(
          rate({ tiers: [{ type: 'CartScore', score: 1, price: { centAmount: 200 }, isMatching: true }] }),
          1050,
        ),
      ).toBe(200);
    });

    it('should apply freeAbove', () => {
      expect(getShippingRateCentAmount(rate({ freeAbove: { centAmount: 3000 } }), 3000)).toBe(0);
      expect(getShippingRateCentAmount(rate({ freeAbove: { centAmount: 3000 } }), 2999)).toBe(500);
    });

    it('should return undefined for a matching tier priced by a function', () => {
      expect(
        getShippingRateCentAmount(
          rate({ tiers: [{ type: 'CartScore', score: 1, priceFunction: { function: 'x' }, isMatching: true }] }),
          1050,
        ),
      ).toBeUndefined();
    });
  });

  describe('findShippingTaxRate', () => {
    const taxCategory = {
      rates: [
        { country: 'DE', amount: 0.19, includedInPrice: true },
        { country: 'US', state: 'NY', amount: 0.08, includedInPrice: false },
        { country: 'US', amount: 0.05, includedInPrice: false },
      ],
    } as unknown as TaxCategory;

    it('should take the country rate without state', () => {
      expect(findShippingTaxRate(taxCategory, 'US')?.amount).toBe(0.05);
      expect(findShippingTaxRate(taxCategory, 'DE')?.amount).toBe(0.19);
    });

    it('should ignore state rates', () => {
      const stateOnly = {
        rates: [{ country: 'US', state: 'NY', amount: 0.08, includedInPrice: false }],
      } as TaxCategory;

      expect(findShippingTaxRate(stateOnly, 'US')).toBeUndefined();
    });

    it('should return undefined without a rate for the country', () => {
      expect(findShippingTaxRate(taxCategory, 'FR')).toBeUndefined();
    });
  });

  describe('mapShippingMethodToOption', () => {
    const price = { currencyCode: 'EUR', fractionDigits: 2 };

    it('should map with localized name and key reference', () => {
      expect(mapShippingMethodToOption(shippingMethod({}), 595, price, 'de-DE')).toEqual({
        reference: 'key:standard',
        description: 'Standardversand',
        amount: { currency: 'EUR', value: '5.95' },
      });
    });

    it('should use the id reference and name without key and translation', () => {
      expect(mapShippingMethodToOption(shippingMethod({}, { key: undefined }), 495, price, 'fr')).toEqual({
        reference: 'id:sm-id',
        description: 'Standard',
        amount: { currency: 'EUR', value: '4.95' },
      });
    });
  });

  describe('createSessionFingerprint', () => {
    const params = (sessionRef: string, callbackUrl?: string, amount = '10.00') =>
      ({
        amount: { currency: 'EUR', value: amount },
        description: 'Order 1',
        redirectUrl: 'https://shop.test/return',
        lines: [],
        metadata: { ctPaymentId: 'payment-id', ctCartId: 'cart-id', sessionRef },
        payment: { webhookUrl: 'https://processor.test/webhook' },
        requiredCustomerDetails: ['email'],
        ...(callbackUrl ? { shipping: { callbackUrl } } : {}),
      }) as unknown as Parameters<typeof createSessionFingerprint>[0];

    it('should ignore sessionRef and callback token', () => {
      expect(createSessionFingerprint(params('ref-1', 'https://p.test/cb?ref=a'))).toBe(
        createSessionFingerprint(params('ref-2', 'https://p.test/cb?ref=b')),
      );
    });

    it('should change with the amount and the shipping mode', () => {
      const base = createSessionFingerprint(params('ref-1'));

      expect(createSessionFingerprint(params('ref-1', undefined, '20.00'))).not.toBe(base);
      expect(createSessionFingerprint(params('ref-1', 'https://p.test/cb?ref=a'))).not.toBe(base);
    });
  });
});
