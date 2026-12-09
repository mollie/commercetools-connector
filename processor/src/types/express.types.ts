import { Amount, SessionLineItem, SessionRequest } from 'mollie-api-typescript/models';

export type ExpressShippingMode = 'none' | 'dynamic';
export type ExpressRequiredCustomerDetail = 'email' | 'billing-address' | 'shipping-address';

/**
 * Written by the shop to the payment custom field `sctm_express_session_request`.
 */
export type ExpressSessionRequest = {
  description: string;
  redirectUrl: string;
  lines: SessionLineItem[];
  locale?: string;
  metadata?: Record<string, unknown>;
  requiredCustomerDetails?: ExpressRequiredCustomerDetail[];
  shipping?: ExpressShippingMode;
};

/**
 * Written by the connector to the payment custom field `sctm_express_session_response`.
 */
export type ExpressSessionResponse = {
  sessionId: string;
  clientAccessToken: string;
  sessionRef: string;
  amount: Amount;
  shipping: ExpressShippingMode;
  createdAt: string;
  callbackTokenHash?: string;
};

export type ExpressSessionMetadata = {
  ctPaymentId: string;
  ctCartId: string;
  sessionRef: string;
  [key: string]: unknown;
};

/**
 * Session request as the connector sends it: always with metadata, webhook URL and required customer details.
 */
export type MollieSessionCreateParams = SessionRequest & {
  metadata: ExpressSessionMetadata;
  payment: { webhookUrl: string };
  requiredCustomerDetails: ExpressRequiredCustomerDetail[];
};

export type MollieAddress = {
  organizationName?: string;
  title?: string;
  givenName?: string;
  familyName?: string;
  email?: string;
  phone?: string;
  streetAndNumber?: string;
  streetAdditional?: string;
  postalCode?: string;
  city?: string;
  region?: string;
  country?: string;
};

export type ShippingCallbackRequest = {
  event: 'shipping-address-changed';
  sessionId: string;
  shippingAddress: {
    country: string;
    region?: string;
    city?: string;
    postalCode?: string;
  };
};

export type ShippingCallbackOption = {
  reference: string;
  description: string;
  amount: Amount;
};

export type ShippingCallbackResponse =
  | { statusCode: 200; body: { options: ShippingCallbackOption[] } }
  | {
      statusCode: 422;
      body: { type: 'unsupported-address' | 'unsupported-postal-code' | 'unsupported-country'; detail: string };
    };
