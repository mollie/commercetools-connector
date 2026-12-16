import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Cart, Payment, Transaction } from '@commercetools/platform-sdk';
import {
  createCapturePayment,
  createMolliePayment,
  getApplePaySession,
  getPaymentById,
} from '../../src/mollie/payment.mollie';
import { listPaymentRefunds } from '../../src/mollie/refund.mollie';
import { createMollieCreatePaymentParams } from '../../src/utils/map.utils';
import { getPaymentStatusUpdateAction, getRefundStatusUpdateActions } from '../../src/service/payment.service';
import { CTTransaction } from '../../src/types/commercetools.types';
import { MOLLIE_USER_AGENT } from '../../src/utils/constant.utils';
import { getApiKey } from '../../src/utils/config.utils';

// Runs the real mollie-api-typescript client; only the HTTP layer (global fetch) is replaced.

const fetchMock = jest.fn<typeof fetch>();
const originalFetch = global.fetch;

const respondWith = (status: number, body: unknown) => {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/hal+json' } }),
  );
};

const sentRequest = (): Request => fetchMock.mock.calls[0][0] as Request;

const link = (href: string, type = 'application/hal+json') => ({ href, type });

const molliePaymentResponse = (overrides: Record<string, unknown> = {}) => ({
  resource: 'payment',
  id: 'tr_5B8cwPMGnU',
  mode: 'test',
  status: 'open',
  isCancelable: false,
  amount: { value: '15.04', currency: 'EUR' },
  description: 'Order #12345',
  method: 'creditcard',
  metadata: { order_id: '12345' },
  details: null,
  profileId: 'pfl_QkEhN94Ba',
  sequenceType: 'oneoff',
  redirectUrl: 'https://webshop.example.org/order/12345/',
  webhookUrl: 'https://connector.example.org/webhook',
  createdAt: '2026-12-08T09:13:37+00:00',
  expiresAt: '2026-12-08T09:28:37+00:00',
  _links: {
    self: link('https://api.mollie.com/v2/payments/tr_5B8cwPMGnU'),
    checkout: link('https://www.mollie.com/checkout/select-method/5B8cwPMGnU', 'text/html'),
    dashboard: link('https://www.mollie.com/dashboard/org_12345678/payments/tr_5B8cwPMGnU', 'text/html'),
    documentation: link('https://docs.mollie.com/reference/create-payment', 'text/html'),
  },
  ...overrides,
});

const merchantLine = {
  type: 'physical',
  description: 'LEGO 4440 Forest Police Station',
  quantity: 1,
  unitPrice: { currency: 'EUR', value: '10.09' },
  totalAmount: { currency: 'EUR', value: '10.09' },
  vatRate: '19.00',
  vatAmount: { currency: 'EUR', value: '1.61' },
  sku: '5702016116977',
};

const billingAddress = {
  givenName: 'Piet',
  familyName: 'Mondriaan',
  email: 'piet@example.org',
  streetAndNumber: 'Keizersgracht 126',
  postalCode: '1015 CW',
  city: 'Amsterdam',
  country: 'NL',
};

const ctPayment = (method: string, createPaymentRequest: Record<string, unknown>): Payment =>
  ({
    id: 'ct-payment-id',
    amountPlanned: { type: 'centPrecision', currencyCode: 'EUR', centAmount: 1009, fractionDigits: 2 },
    paymentMethodInfo: { method },
    custom: {
      type: { typeId: 'type', id: 'payment-type' },
      fields: { sctm_create_payment_request: JSON.stringify(createPaymentRequest) },
    },
  }) as unknown as Payment;

const cartWithShipping = {
  id: 'cart-id',
  customLineItems: [],
  shippingInfo: { price: { centAmount: 495, fractionDigits: 2, currencyCode: 'EUR' } },
} as unknown as Cart;

beforeEach(() => {
  global.fetch = fetchMock;
});

afterEach(() => {
  global.fetch = originalFetch;
  fetchMock.mockReset();
});

describe('createMolliePayment with mollie-api-typescript', () => {
  const baseRequest = {
    description: 'Order #12345',
    redirectUrl: 'https://webshop.example.org/order/12345/',
    locale: 'nl_NL',
    metadata: { order_id: '12345' },
    lines: [merchantLine],
  };

  it.each([
    ['creditcard', { ...baseRequest, cardToken: 'tkn_UqAvArKkre', billingAddress }],
    ['blik', { ...baseRequest, billingEmail: 'piet@example.org', billingAddress: { ...billingAddress, email: '' } }],
    ['klarna', { ...baseRequest, billingAddress, shippingAddress: billingAddress, captureMode: 'manual' }],
  ])('should send a %s payment built from the commercetools payment', async (method, createPaymentRequest) => {
    respondWith(201, molliePaymentResponse({ method }));

    const params = createMollieCreatePaymentParams(
      ctPayment(method, createPaymentRequest),
      'https://connector.example.org/processor',
      0,
      cartWithShipping,
    );
    const payment = await createMolliePayment(params);

    const request = sentRequest();
    const body = await request.json();

    expect(request.method).toBe('POST');
    expect(request.url).toBe('https://api.mollie.com/v2/payments');
    expect(request.headers.get('Authorization')).toBe(`Bearer ${getApiKey()}`);
    expect(request.headers.get('User-Agent')).toMatch(new RegExp(` ${MOLLIE_USER_AGENT}$`));
    expect(body).toMatchObject({
      method,
      amount: { currency: 'EUR', value: '10.09' },
      description: 'Order #12345',
      webhookUrl: 'https://connector.example.org/webhook',
      locale: 'nl_NL',
      metadata: { order_id: '12345' },
      lines: [merchantLine, expect.objectContaining({ totalAmount: { currency: 'EUR', value: '4.95' } })],
    });
    expect(payment.links.checkout?.href).toBe('https://www.mollie.com/checkout/select-method/5B8cwPMGnU');
  });

  it('should send the card token and the BLIK billing email where Mollie expects them', async () => {
    respondWith(201, molliePaymentResponse());
    await createMolliePayment(
      createMollieCreatePaymentParams(
        ctPayment('creditcard', { ...baseRequest, cardToken: 'tkn_UqAvArKkre' }),
        'https://connector.example.org/processor',
        0,
        cartWithShipping,
      ),
    );
    expect(await sentRequest().json()).toMatchObject({ cardToken: 'tkn_UqAvArKkre' });

    fetchMock.mockReset();
    respondWith(201, molliePaymentResponse({ method: 'blik' }));
    await createMolliePayment(
      createMollieCreatePaymentParams(
        ctPayment('blik', { ...baseRequest, billingEmail: 'piet@example.org', billingAddress: { country: 'PL' } }),
        'https://connector.example.org/processor',
        0,
        cartWithShipping,
      ),
    );
    expect(await sentRequest().json()).toMatchObject({
      billingAddress: { country: 'PL', email: 'piet@example.org' },
    });
  });
});

describe('webhook path with mollie-api-typescript', () => {
  it('should map a paid Mollie payment and its refunds to commercetools actions', async () => {
    respondWith(200, molliePaymentResponse({ status: 'paid', paidAt: '2026-12-08T09:15:00+00:00' }));
    respondWith(200, {
      count: 1,
      _embedded: {
        refunds: [
          {
            resource: 'refund',
            id: 're_4qqhO89gsT',
            mode: 'test',
            amount: { currency: 'EUR', value: '5.00' },
            status: 'refunded',
            createdAt: '2026-12-08T10:00:00+00:00',
            description: 'Order #12345',
            metadata: null,
            paymentId: 'tr_5B8cwPMGnU',
            settlementAmount: { currency: 'EUR', value: '-5.00' },
            _links: {
              self: link('https://api.mollie.com/v2/payments/tr_5B8cwPMGnU/refunds/re_4qqhO89gsT'),
              payment: link('https://api.mollie.com/v2/payments/tr_5B8cwPMGnU'),
              documentation: link('https://docs.mollie.com/reference/get-refund', 'text/html'),
            },
          },
        ],
      },
      _links: {
        self: link('https://api.mollie.com/v2/payments/tr_5B8cwPMGnU/refunds?limit=250'),
        previous: null,
        next: null,
        documentation: link('https://docs.mollie.com/reference/list-refunds', 'text/html'),
      },
    });

    const payment = await getPaymentById('tr_5B8cwPMGnU');
    const refunds = await listPaymentRefunds(payment.id);

    expect((fetchMock.mock.calls[0][0] as Request).url).toBe('https://api.mollie.com/v2/payments/tr_5B8cwPMGnU');
    expect((fetchMock.mock.calls[1][0] as Request).url).toBe(
      'https://api.mollie.com/v2/payments/tr_5B8cwPMGnU/refunds?limit=250',
    );

    const transactions = [
      { id: 'charge', type: 'Charge', interactionId: 'tr_5B8cwPMGnU', state: 'Pending' },
      { id: 'refund', type: 'Refund', interactionId: 're_4qqhO89gsT', state: 'Pending' },
    ];

    expect(getPaymentStatusUpdateAction(transactions as Transaction[], payment)).toEqual([
      { action: 'changeTransactionState', transactionId: 'charge', state: 'Success' },
    ]);
    expect(getRefundStatusUpdateActions(transactions as CTTransaction[], refunds)).toEqual([
      { action: 'changeTransactionState', transactionId: 'refund', state: 'Success' },
    ]);
  });
});

describe('createCapturePayment with mollie-api-typescript', () => {
  it('should send the capture and read the Mollie capture response', async () => {
    respondWith(201, {
      resource: 'capture',
      id: 'cpt_mNepDkEtco6ah3QNPUGYH',
      mode: 'test',
      description: 'Capture for order #12345',
      amount: { value: '10.09', currency: 'EUR' },
      status: 'pending',
      paymentId: 'tr_5B8cwPMGnU',
      createdAt: '2026-12-08T09:29:56+00:00',
      _links: {
        self: link('https://api.mollie.com/v2/payments/tr_5B8cwPMGnU/captures/cpt_mNepDkEtco6ah3QNPUGYH'),
        payment: link('https://api.mollie.com/v2/payments/tr_5B8cwPMGnU'),
        documentation: link('https://docs.mollie.com/reference/create-capture', 'text/html'),
      },
    });

    const capture = await createCapturePayment({
      paymentId: 'tr_5B8cwPMGnU',
      amount: { value: '10.09', currency: 'EUR' },
      description: 'Capture for order #12345',
    });

    const request = sentRequest();
    expect(request.url).toBe('https://api.mollie.com/v2/payments/tr_5B8cwPMGnU/captures');
    expect(await request.json()).toEqual({
      amount: { value: '10.09', currency: 'EUR' },
      description: 'Capture for order #12345',
    });
    expect(capture).toMatchObject({ id: 'cpt_mNepDkEtco6ah3QNPUGYH', status: 'pending' });
  });
});

describe('getApplePaySession with mollie-api-typescript', () => {
  it('should request the session and return the Apple Pay payload unchanged', async () => {
    const applePaySession = {
      epochTimestamp: 1555507053169,
      expiresAt: 1555510653169,
      merchantSessionIdentifier:
        'SSH2EAF8AFAEAA94DEEA898162A5DAFD36E_916523AAED1343F5BC5815E12BEE9250AFFDC1A17C46B0DE5A943F0F94927C24',
      nonce: '0206b8db',
      merchantIdentifier: 'BD62FEB196874511C22DB28A9E14A89E3534C93194F73EA417EC566368D391EB',
      domainName: 'pay.example.org',
      displayName: "Chuck Norris's Store",
      signature: '308006092a864886f7...',
    };
    // Mollie's OpenAPI spec, which the client is generated from, defines 201 for this endpoint
    respondWith(201, applePaySession);

    const session = await getApplePaySession({
      domain: 'pay.example.org',
      validationUrl: 'https://apple-pay-gateway-cert.apple.com/paymentservices/paymentSession',
    });

    const request = sentRequest();
    expect(request.url).toBe('https://api.mollie.com/v2/wallets/applepay/sessions');
    expect(await request.json()).toEqual({
      domain: 'pay.example.org',
      validationUrl: 'https://apple-pay-gateway-cert.apple.com/paymentservices/paymentSession',
    });
    expect(session).toEqual(applePaySession);
  });
});
