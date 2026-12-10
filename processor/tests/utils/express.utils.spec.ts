import { describe, expect, it } from '@jest/globals';
import { Cart, Payment, ShippingMethod, ShippingRate, TaxCategory, TaxRate } from '@commercetools/platform-sdk';
import {
  createMollieSessionParams,
  createShippingCallbackUrl,
  findShippingTaxRate,
  getCartValueCentAmount,
  getExpressAddresses,
  getGrossShippingCentAmount,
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
  description: 'Item',
  quantity: 1,
  unitPrice: { currency: 'EUR', value: '10.00' },
  totalAmount: { currency: 'EUR', value: '10.00' },
};

const validRequest: ExpressSessionRequest = {
  description: 'Order 1',
  redirectUrl: 'https://shop.test/return',
  lines: [line],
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
    lineItems: [{ totalPrice: { centAmount: 1000 } }],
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
      [{ ...validRequest, lines: [] }, 'lines must be a non-empty array'],
      [{ ...validRequest, shipping: 'fixed' }, 'shipping must be "none" or "dynamic"'],
      [{ ...validRequest, cartMode: 'copy' }, 'cartMode must be "shared" or "dedicated"'],
      [{ ...validRequest, requiredCustomerDetails: ['phone'] }, 'requiredCustomerDetails may only contain'],
    ])('should reject invalid requests', (request, message) => {
      expect(() => parseExpressSessionRequest(paymentWithRequest(request))).toThrow(message);
    });
  });

  describe('createMollieSessionParams', () => {
    const options = { webhookUrl: 'https://processor.test/webhook', sessionRef: 'ref-1' };

    it('should build the session from amountPlanned and add metadata the shop cannot override', () => {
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

    it('should pass the lines unchanged without dynamic shipping', () => {
      const params = createMollieSessionParams(
        paymentWithRequest(validRequest),
        cart({ shippingInfo: { price: { currencyCode: 'EUR', centAmount: 495, fractionDigits: 2 } } } as Partial<Cart>),
        validRequest,
        options,
      );

      expect(params.lines).toEqual([line]);
      expect(params.shipping).toBeUndefined();
    });

    it('should set the callback URL and no shipping line with dynamic shipping', () => {
      const params = createMollieSessionParams(
        paymentWithRequest(validRequest),
        cart({ shippingInfo: { price: { currencyCode: 'EUR', centAmount: 495, fractionDigits: 2 } } } as Partial<Cart>),
        validRequest,
        { ...options, callbackUrl: 'https://processor.test/express/shipping-options?ref=abc' },
      );

      expect(params.lines).toEqual([line]);
      expect(params.shipping).toEqual({ callbackUrl: 'https://processor.test/express/shipping-options?ref=abc' });
    });

    it('should reject a shipping_fee line with dynamic shipping', () => {
      expect(() =>
        createMollieSessionParams(
          paymentWithRequest(validRequest),
          cart(),
          { ...validRequest, lines: [line, { ...line, type: 'shipping_fee' }] },
          { ...options, callbackUrl: 'https://processor.test/express/shipping-options?ref=abc' },
        ),
      ).toThrow('lines must not contain a shipping_fee line');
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

    it('should map the region to state, which commercetools uses for zones and taxes', () => {
      const result = getExpressAddresses(undefined, { ...shippingAddress, country: 'US', region: 'CO' });

      expect(result.shipping).toMatchObject({ country: 'US', region: 'CO', state: 'CO' });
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
    it('should take the cart total without shipping costs', () => {
      expect(
        getCartValueCentAmount(cart({ totalPrice: { currencyCode: 'EUR', centAmount: 1700 } } as Partial<Cart>)),
      ).toBe(1700);
    });

    it('should subtract the (discounted) shipping price already on the cart', () => {
      const withShipping = (shippingInfo: unknown) =>
        cart({ totalPrice: { currencyCode: 'EUR', centAmount: 2000 }, shippingInfo } as unknown as Partial<Cart>);

      expect(getCartValueCentAmount(withShipping({ price: { centAmount: 495 } }))).toBe(1505);
      expect(
        getCartValueCentAmount(
          withShipping({ price: { centAmount: 495 }, discountedPrice: { value: { centAmount: 0 } } }),
        ),
      ).toBe(2000);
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

    it('should prefer the state rate and fall back to the country rate', () => {
      expect(findShippingTaxRate(taxCategory, 'US', 'ny')?.amount).toBe(0.08);
      expect(findShippingTaxRate(taxCategory, 'US', 'CA')?.amount).toBe(0.05);
      expect(findShippingTaxRate(taxCategory, 'DE')?.amount).toBe(0.19);
    });

    it('should return undefined without a rate for the country', () => {
      expect(findShippingTaxRate(taxCategory, 'FR')).toBeUndefined();
    });
  });

  describe('getGrossShippingCentAmount', () => {
    const taxRate = (amount: number, includedInPrice: boolean) => ({ amount, includedInPrice }) as TaxRate;

    it('should keep prices that include the tax', () => {
      expect(getGrossShippingCentAmount(500, taxRate(0.19, true))).toBe(500);
    });

    it('should add the tax to net prices', () => {
      expect(getGrossShippingCentAmount(500, taxRate(0.19, false))).toBe(595);
    });

    it('should round half tax amounts with the cart rounding mode', () => {
      // 250 * 0.05 = 12.5
      expect(getGrossShippingCentAmount(250, taxRate(0.05, false), 'HalfEven')).toBe(262);
      expect(getGrossShippingCentAmount(250, taxRate(0.05, false), 'HalfUp')).toBe(263);
      expect(getGrossShippingCentAmount(250, taxRate(0.05, false), 'HalfDown')).toBe(262);
      // 270 * 0.05 = 13.5
      expect(getGrossShippingCentAmount(270, taxRate(0.05, false), 'HalfEven')).toBe(284);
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
});
