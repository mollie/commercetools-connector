import { Method, MollieClient, Payment } from '@mollie/api-client';

// Not exported at the package root of @mollie/api-client 4.6
export type Amount = Payment['amount'];
export type CreateCaptureParameters = Parameters<MollieClient['paymentCaptures']['create']>[0];

// Raw response of GET /v2/methods/all
export type MollieMethodList = {
  count: number;
  _embedded: { methods: Method[] };
};

export type ParsedMethodsRequestType = {
  locale?: string;
  billingCountry?: string;
  includeWallets?: string;
  orderLineCategories?: string;
  issuers?: string;
  pricing?: string;
  sequenceType?: string;
};

export type ApplePaySessionRequest = {
  domain: string;
  validationUrl: string;
};
export enum CustomPaymentMethod {
  blik = 'blik',
}

export type CustomPayment = Readonly<{
  id: string;
  createdAt: string;
  method: CustomPaymentMethod;
  _links?: { checkout?: { href: string } };
}>;

export enum SupportedPaymentMethods {
  ideal = 'ideal',
  creditcard = 'creditcard',
  bancontact = 'bancontact',
  banktransfer = 'banktransfer',
  przelewy24 = 'przelewy24',
  kbc = 'kbc',
  blik = 'blik',
  applepay = 'applepay',
  paypal = 'paypal',
  giftcard = 'giftcard',
  klarna = 'klarna',
  trustly = 'trustly',
  bancomatpay = 'bancomatpay',
  mbway = 'mbway',
  multibanco = 'multibanco',
  satispay = 'satispay',
  twint = 'twint',
  paybybank = 'paybybank',
  eps = 'eps',
  in3 = 'in3',
  alma = 'alma',
  payconiq = 'payconiq',
  riverty = 'riverty',
  swish = 'swish',
}
