import { Amount as MollieAmount, PaymentRequest, PaymentResponse, RefundResponse } from 'mollie-api-typescript/models';
import {
  ListAllMethodsRequest,
  ListAllMethodsResponse,
  ListMethodsRequest,
  ListMethodsResponse,
  ListRefundsResponseBody,
} from 'mollie-api-typescript/models/operations';

export type Amount = MollieAmount;
export type MolliePayment = PaymentResponse;
export type MollieRefund = RefundResponse;
export type MollieRefundListItem = ListRefundsResponseBody['embedded']['refunds'][number];
export type MollieMethod = ListMethodsResponse['embedded']['methods'][number];
export type MethodsListParams = ListMethodsRequest;
export type AllMethodsListParams = ListAllMethodsRequest;

// `include` goes into the query string, everything else into the request body
export type PaymentCreateParams = PaymentRequest & { include?: string };

export type CreateCaptureParameters = {
  paymentId: string;
  amount?: Amount;
  description?: string;
};

export type PaymentRefundCreateParams = {
  paymentId: string;
  amount: Amount;
};

export type PaymentRefundGetParams = {
  paymentId: string;
};

export type PaymentRefundCancelParams = {
  paymentId: string;
};

// Response of GET /application/methods, keeps the raw Mollie shape the Merchant Center app reads
export type MollieMethodList = {
  count: number;
  _embedded: { methods: ListAllMethodsResponse['embedded']['methods'] };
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

export type PaymentLinkSource = {
  amount: Amount;
  description: string;
  lines?: unknown[] | null;
  billingAddress?: object;
  shippingAddress?: object;
};

export type PaymentLinkSettings = {
  validityDays: number;
  redirectUrl?: string;
};

export type PaymentLinkInput = {
  ctPaymentId: string;
  // Failed tr_ id, or the expired pl_ id on re-create
  idempotencySource: string;
  source: PaymentLinkSource;
  validFrom?: string;
  extensionUrl: string;
  settings: PaymentLinkSettings;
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
  links?: { checkout?: { href: string } };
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
