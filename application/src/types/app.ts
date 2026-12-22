export type MollieMethod = {
  resource: string;
  description: string;
  id: string;
  image: {
    svg: string;
    size1x: string;
    size2x: string;
  };
  maximumAmount: {
    value: string;
    currency: string;
  };
  minimumAmount: {
    value: string;
    currency: string;
  };
  pricing: {
    value: string;
    currency: string;
  }[];
  status: string;
  _links: {
    self: {
      href: string;
      type: string;
    };
  };
};

export type CustomMethodObject = {
  id: string;
  technicalName: string;
  name: Record<string, string>;
  description?: Record<string, string>;
  imageUrl: string;
  status: string;
  displayOrder?: number;
  pricingConstraints?: TPricingConstraintItem[];
};

export type TPricingConstraintItem = {
  id?: number | string;
  currencyCode: string;
  countryCode: string;
  minAmount: number;
  maxAmount: number;
  surchargeCost?: string;
};

export type MollieResult = {
  _embedded: {
    methods: MollieMethod[];
  };
};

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
  billink = 'billink',
}

export const PaymentsWithResitrctedSurcharge = ['klarna', 'in3', 'alma'];

export const PaymentsWithCountryRestrictedSurcharge: Record<string, string[]> =
  {
    riverty: ['NL'],
    billink: ['NL'],
  };

export const isSurchargeRestrictedInCountry = (
  methodId: string,
  countryCode: string
): boolean =>
  PaymentsWithCountryRestrictedSurcharge[methodId]?.includes(countryCode) ??
  false;

export const MANUAL_CAPTURE_SUPPORTED_METHODS = [
  'creditcard',
  'klarna',
  'riverty',
  'billink',
];

export const MANUAL_CAPTURE_REQUIRED_METHODS = ['billink', 'riverty'];

/**
 * Whether the method defaults to manual capture when the request has no captureMode
 */
export const isManualCaptureEffective = (
  methodId: string,
  methodManualCapture?: boolean
): boolean =>
  MANUAL_CAPTURE_REQUIRED_METHODS.includes(methodId) ||
  (MANUAL_CAPTURE_SUPPORTED_METHODS.includes(methodId) &&
    methodManualCapture === true);
