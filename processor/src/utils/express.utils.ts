import { createHash, timingSafeEqual } from 'node:crypto';
import {
  BaseAddress,
  Cart,
  Payment,
  RoundingMode,
  ShippingMethod,
  ShippingRate,
  TaxCategory,
  TaxRate,
  TypedMoney,
} from '@commercetools/platform-sdk';
import CustomError from '../errors/custom.error';
import { logger } from './logger.utils';
import { parseStringToJsonObject } from './app.utils';
import { convertCTToMollieAmountValue, makeMollieAmount } from './mollie.utils';
import {
  CustomFields,
  EXPRESS_SESSION_REF_METADATA_KEY,
  EXPRESS_SHIPPING_OPTIONS_PATH,
  EXPRESS_SHIPPING_REFERENCE_PREFIX,
  EXPRESS_LOG_PREFIX,
  MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM,
} from './constant.utils';
import {
  ExpressRequiredCustomerDetail,
  ExpressSessionMetadata,
  ExpressSessionRequest,
  ExpressSessionResponse,
  MollieAddress,
  MollieSessionCreateParams,
  ShippingCallbackOption,
  ShippingCallbackRequest,
} from '../types/express.types';

const REQUIRED_CUSTOMER_DETAILS: ExpressRequiredCustomerDetail[] = ['email', 'billing-address', 'shipping-address'];

const SESSION_ID_PATTERN = /^sess_[A-Za-z0-9]+$/;
const CALLBACK_TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const CT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COUNTRY_PATTERN = /^[A-Z]{2}$/;

const fail = (message: string, ctPaymentId?: string): never => {
  const errorMessage = `${EXPRESS_LOG_PREFIX} - ${message}`;
  logger.error(errorMessage, { commerceToolsId: ctPaymentId });

  throw new CustomError(400, errorMessage);
};

const isHttpUrl = (value: unknown): boolean => {
  if (typeof value !== 'string') {
    return false;
  }

  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
};

export const parseExpressSessionRequest = (ctPayment: Payment): ExpressSessionRequest => {
  const request = parseStringToJsonObject(
    ctPayment.custom?.fields?.[CustomFields.express.session.request],
    CustomFields.express.session.request,
    EXPRESS_LOG_PREFIX,
    ctPayment.id,
  ) as ExpressSessionRequest;

  if (typeof request.description !== 'string' || request.description.trim() === '') {
    fail('description is required', ctPayment.id);
  }

  if (!isHttpUrl(request.redirectUrl)) {
    fail('redirectUrl must be a valid URL', ctPayment.id);
  }

  if (!Array.isArray(request.lines) || request.lines.length === 0) {
    fail('lines must be a non-empty array', ctPayment.id);
  }

  if (request.shipping !== undefined && request.shipping !== 'none' && request.shipping !== 'dynamic') {
    fail('shipping must be "none" or "dynamic"', ctPayment.id);
  }

  if (
    request.requiredCustomerDetails !== undefined &&
    (!Array.isArray(request.requiredCustomerDetails) ||
      request.requiredCustomerDetails.some((detail) => !REQUIRED_CUSTOMER_DETAILS.includes(detail)))
  ) {
    fail(`requiredCustomerDetails may only contain ${REQUIRED_CUSTOMER_DETAILS.join(', ')}`, ctPayment.id);
  }

  return request;
};

export const getExpressSessionResponse = (ctPayment: Payment): ExpressSessionResponse | undefined => {
  const raw = ctPayment.custom?.fields?.[CustomFields.express.session.response];
  if (!raw) {
    return undefined;
  }

  try {
    return JSON.parse(raw) as ExpressSessionResponse;
  } catch {
    logger.error(`${EXPRESS_LOG_PREFIX} - Failed to parse ${CustomFields.express.session.response}`, {
      commerceToolsId: ctPayment.id,
    });

    return undefined;
  }
};

export const hashCallbackToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export const isValidCallbackToken = (token: unknown, expectedHash: string | undefined): boolean => {
  if (typeof token !== 'string' || !CALLBACK_TOKEN_PATTERN.test(token) || !expectedHash) {
    return false;
  }

  const actual = Buffer.from(hashCallbackToken(token), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');

  return actual.length === expected.length && timingSafeEqual(actual, expected);
};

export const isValidCTId = (id: unknown): id is string => typeof id === 'string' && CT_ID_PATTERN.test(id);

/**
 * The commercetools payment id lets the callback load the payment by id before checking the token,
 * so an unauthenticated request costs one cheap lookup.
 */
export const createShippingCallbackUrl = (extensionUrl: string, ctPaymentId: string, callbackToken: string): string => {
  const url = new URL(EXPRESS_SHIPPING_OPTIONS_PATH, new URL(extensionUrl).origin);
  url.searchParams.set('payment', ctPaymentId);
  url.searchParams.set('ref', callbackToken);

  return url.toString();
};

export const createMollieSessionParams = (
  ctPayment: Payment,
  cart: Cart,
  request: ExpressSessionRequest,
  options: { webhookUrl: string; sessionRef: string; callbackUrl?: string },
): MollieSessionCreateParams => {
  if (options.callbackUrl && request.lines.some((line) => line.type === 'shipping_fee')) {
    fail('lines must not contain a shipping_fee line when shipping is "dynamic"', ctPayment.id);
  }

  const metadata: ExpressSessionMetadata = {
    ...(request.metadata ?? {}),
    ctPaymentId: ctPayment.id,
    ctCartId: cart.id,
    [EXPRESS_SESSION_REF_METADATA_KEY]: options.sessionRef,
  };

  return {
    amount: makeMollieAmount(ctPayment.amountPlanned),
    description: request.description,
    redirectUrl: request.redirectUrl,
    lines: request.lines,
    ...(request.locale ? { locale: request.locale } : {}),
    metadata,
    payment: {
      webhookUrl: options.webhookUrl,
    },
    requiredCustomerDetails: request.requiredCustomerDetails ?? REQUIRED_CUSTOMER_DETAILS,
    ...(options.callbackUrl ? { shipping: { callbackUrl: options.callbackUrl } } : {}),
  };
};

export const isExpressSessionMetadata = (metadata: unknown): metadata is ExpressSessionMetadata => {
  if (!metadata || typeof metadata !== 'object') {
    return false;
  }

  const { ctPaymentId, sessionRef } = metadata as Record<string, unknown>;

  return typeof ctPaymentId === 'string' && ctPaymentId !== '' && typeof sessionRef === 'string' && sessionRef !== '';
};

const hasStreet = (address?: MollieAddress): boolean => !!address?.streetAndNumber && !!address?.country;

const mapMollieAddressToCTAddress = (address: MollieAddress, email?: string): BaseAddress => {
  const mapped: BaseAddress = {
    country: address.country as string,
    title: address.title,
    firstName: address.givenName,
    lastName: address.familyName,
    company: address.organizationName,
    streetName: address.streetAndNumber,
    additionalStreetInfo: address.streetAdditional,
    postalCode: address.postalCode,
    city: address.city,
    region: address.region,
    state: address.region?.trim(),
    phone: address.phone,
    email: email ?? address.email,
  };

  return Object.fromEntries(
    Object.entries(mapped).filter(([, value]) => value !== undefined && value !== ''),
  ) as BaseAddress;
};

/**
 * PayPal only sends the email in the billing address, Google Pay sends the full address.
 * Without a street in the billing address the shipping address is used instead.
 */
export const getExpressAddresses = (
  billingAddress?: MollieAddress,
  shippingAddress?: MollieAddress,
): { email?: string; billing?: BaseAddress; shipping?: BaseAddress } => {
  const email = billingAddress?.email ?? shippingAddress?.email;
  const shipping = hasStreet(shippingAddress)
    ? mapMollieAddressToCTAddress(shippingAddress as MollieAddress)
    : undefined;

  let billing: BaseAddress | undefined;
  if (hasStreet(billingAddress)) {
    billing = mapMollieAddressToCTAddress(billingAddress as MollieAddress, email);
  } else if (hasStreet(shippingAddress)) {
    billing = mapMollieAddressToCTAddress(shippingAddress as MollieAddress, email);
  }

  return { email, billing, shipping };
};

const createShippingReference = (shippingMethod: ShippingMethod): string =>
  shippingMethod.key
    ? `${EXPRESS_SHIPPING_REFERENCE_PREFIX.key}${shippingMethod.key}`
    : `${EXPRESS_SHIPPING_REFERENCE_PREFIX.id}${shippingMethod.id}`;

export const parseShippingReference = (reference?: string): { key: string } | { id: string } | undefined => {
  if (!reference) {
    return undefined;
  }

  if (reference.startsWith(EXPRESS_SHIPPING_REFERENCE_PREFIX.key)) {
    return { key: reference.slice(EXPRESS_SHIPPING_REFERENCE_PREFIX.key.length) };
  }

  if (reference.startsWith(EXPRESS_SHIPPING_REFERENCE_PREFIX.id)) {
    return { id: reference.slice(EXPRESS_SHIPPING_REFERENCE_PREFIX.id.length) };
  }

  return undefined;
};

export const isValidShippingCallbackRequest = (body: unknown): body is ShippingCallbackRequest => {
  if (!body || typeof body !== 'object') {
    return false;
  }

  const { event, sessionId, shippingAddress } = body as Record<string, any>;

  return (
    event === 'shipping-address-changed' &&
    typeof sessionId === 'string' &&
    SESSION_ID_PATTERN.test(sessionId) &&
    typeof shippingAddress?.country === 'string' &&
    COUNTRY_PATTERN.test(shippingAddress.country) &&
    (shippingAddress.region === undefined || typeof shippingAddress.region === 'string')
  );
};

/**
 * Sum of line item and custom line item prices, without the Mollie surcharge line.
 * Compared with `freeAbove`, which the matching endpoints return but do not apply.
 */
export const getCartValueCentAmount = (cart: Cart): number => {
  const lineItems = cart.lineItems.reduce((sum, item) => sum + item.totalPrice.centAmount, 0);
  const customLineItems = cart.customLineItems
    .filter((item) => item.slug !== MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM)
    .reduce((sum, item) => sum + item.totalPrice.centAmount, 0);

  return lineItems + customLineItems;
};

const getLocalizedName = (shippingMethod: ShippingMethod, locale?: string): string => {
  const names = shippingMethod.localizedName;
  if (names && locale) {
    const language = locale.split(/[-_]/)[0];
    const match = names[locale] ?? names[language];
    if (match) {
      return match;
    }
  }

  return shippingMethod.name;
};

/**
 * Returns the rate commercetools marked as matching (`isMatching`) in the cart currency.
 */
export const getMatchingShippingRate = (shippingMethod: ShippingMethod, currency: string): ShippingRate | undefined =>
  shippingMethod.zoneRates
    .flatMap((zoneRate) => zoneRate.shippingRates)
    .find((shippingRate) => shippingRate.isMatching && shippingRate.price.currencyCode === currency);

/**
 * Price of a matching rate before tax. commercetools marks the matching tier (`isMatching`) for the cart,
 * but returns the configured prices: the tier price and `freeAbove` are applied here.
 * Returns undefined for tiers priced by a function, which needs the cart score.
 */
export const getShippingRateCentAmount = (rate: ShippingRate, cartValueCentAmount: number): number | undefined => {
  if (rate.freeAbove && cartValueCentAmount >= rate.freeAbove.centAmount) {
    return 0;
  }

  const tier = (rate.tiers ?? []).find((shippingRateTier) => shippingRateTier.isMatching);
  if (!tier) {
    return rate.price.centAmount;
  }

  return 'price' in tier && tier.price ? tier.price.centAmount : undefined;
};

/**
 * Tax rate commercetools uses for the shipping method: a rate for the state if there is one, else the country rate.
 */
export const findShippingTaxRate = (taxCategory: TaxCategory, country: string, state?: string): TaxRate | undefined => {
  const countryRates = taxCategory.rates.filter((rate) => rate.country === country);

  return (
    (state ? countryRates.find((rate) => rate.state?.toLowerCase() === state.toLowerCase()) : undefined) ??
    countryRates.find((rate) => !rate.state)
  );
};

const roundHalf = (value: number, mode: RoundingMode): number => {
  const floor = Math.floor(value);
  const fraction = value - floor;
  const epsilon = 1e-9;

  if (Math.abs(fraction - 0.5) > epsilon) {
    return Math.round(value);
  }

  if (mode === 'HalfDown') {
    return floor;
  }

  if (mode === 'HalfEven') {
    return floor % 2 === 0 ? floor : floor + 1;
  }

  return floor + 1;
};

/**
 * Gross price of a shipping rate. Prices of rates with `includedInPrice` are already gross;
 * otherwise the tax is added and rounded like the cart rounds taxes.
 */
export const getGrossShippingCentAmount = (
  centAmount: number,
  taxRate: TaxRate,
  roundingMode: RoundingMode = 'HalfEven',
): number => (taxRate.includedInPrice ? centAmount : centAmount + roundHalf(centAmount * taxRate.amount, roundingMode));

export const mapShippingMethodToOption = (
  shippingMethod: ShippingMethod,
  centAmount: number,
  price: Pick<TypedMoney, 'currencyCode' | 'fractionDigits'>,
  locale?: string,
): ShippingCallbackOption => ({
  reference: createShippingReference(shippingMethod),
  description: getLocalizedName(shippingMethod, locale),
  amount: {
    currency: price.currencyCode,
    value: convertCTToMollieAmountValue(centAmount, price.fractionDigits ?? 2),
  },
});
