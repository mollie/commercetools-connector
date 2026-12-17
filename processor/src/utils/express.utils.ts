import { createHash, timingSafeEqual } from 'node:crypto';
import {
  BaseAddress,
  Cart,
  CentPrecisionMoney,
  LocalizedString,
  Payment,
  ShippingMethod,
  ShippingRate,
  TaxCategory,
  TaxRate,
  TypedMoney,
} from '@commercetools/platform-sdk';
import { SessionLineItem } from 'mollie-api-typescript/models';
import CustomError from '../errors/custom.error';
import { logger } from './logger.utils';
import { parseStringToJsonObject } from './app.utils';
import { convertCTToMollieAmountValue, makeCTMoney, makeMollieAmount } from './mollie.utils';
import {
  CustomFields,
  EXPRESS_SESSION_REF_METADATA_KEY,
  EXPRESS_SHIPPING_OPTIONS_PATH,
  EXPRESS_SHIPPING_REFERENCE_PREFIX,
  EXPRESS_LOG_PREFIX,
  MOLLIE_DISCOUNT_LINE_DESCRIPTION,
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

export const EXPRESS_SESSION_REUSE_MAX_AGE_MS = 30 * 60 * 1000;

/** Everything sent to Mollie except the per-session `sessionRef` and callback token. */
export const createSessionFingerprint = (params: MollieSessionCreateParams): string => {
  const { metadata, shipping, ...rest } = params;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { [EXPRESS_SESSION_REF_METADATA_KEY]: sessionRef, ...requestMetadata } = metadata;

  return createHash('sha256')
    .update(JSON.stringify({ ...rest, metadata: requestMetadata, dynamicShipping: !!shipping }))
    .digest('hex');
};

/** Every Mollie payment adds a transaction, so a session with a newer transaction was used. */
export const isReusableSession = (
  ctPayment: Payment,
  session: ExpressSessionResponse | undefined,
  fingerprint: string,
  now: number = Date.now(),
): session is ExpressSessionResponse => {
  if (!session?.fingerprint || session.fingerprint !== fingerprint || !session.clientAccessToken) {
    return false;
  }

  const createdAt = Date.parse(session.createdAt);
  if (Number.isNaN(createdAt) || now - createdAt >= EXPRESS_SESSION_REUSE_MAX_AGE_MS) {
    return false;
  }

  return !ctPayment.transactions.some((transaction) => {
    const timestamp = Date.parse(transaction.timestamp ?? '');
    return Number.isNaN(timestamp) || timestamp >= createdAt;
  });
};

export const isValidCallbackToken = (token: unknown, expectedHash: string | undefined): boolean => {
  if (typeof token !== 'string' || !CALLBACK_TOKEN_PATTERN.test(token) || !expectedHash) {
    return false;
  }

  const actual = Buffer.from(hashCallbackToken(token), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');

  return actual.length === expected.length && timingSafeEqual(actual, expected);
};

export const isValidCTId = (id: unknown): id is string => typeof id === 'string' && CT_ID_PATTERN.test(id);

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
  const dynamicShipping = !!options.callbackUrl;
  const amount = getExpressAmount(cart, dynamicShipping);
  const lines = createExpressLines(cart, dynamicShipping);

  if (lines.reduce((sum, line) => sum + makeCTMoney(line.totalAmount).centAmount, 0) !== amount.centAmount) {
    fail('Cart lines do not add up to the cart total', ctPayment.id);
  }

  const metadata: ExpressSessionMetadata = {
    ...(request.metadata ?? {}),
    ctPaymentId: ctPayment.id,
    ctCartId: cart.id,
    [EXPRESS_SESSION_REF_METADATA_KEY]: options.sessionRef,
  };

  return {
    amount: makeMollieAmount(amount),
    description: request.description,
    redirectUrl: request.redirectUrl,
    lines,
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
    phone: address.phone,
    email: email ?? address.email,
  };

  return Object.fromEntries(
    Object.entries(mapped).filter(([, value]) => value !== undefined && value !== ''),
  ) as BaseAddress;
};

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

const getMollieSurchargeCentAmount = (cart: Cart): number =>
  cart.customLineItems.find((item) => item.key === MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM)?.totalPrice.centAmount ?? 0;

/**
 * Base for `freeAbove` as commercetools uses it: the sum of the (Custom) Line Item prices,
 * so discounts on the total price do not count. Without the Mollie surcharge, which the write-back removes.
 */
export const getCartValueCentAmount = (cart: Cart): number =>
  [...cart.lineItems, ...cart.customLineItems].reduce((sum, item) => sum + item.totalPrice.centAmount, 0) -
  getMollieSurchargeCentAmount(cart);

const getLineDescription = (name: LocalizedString, locale?: string): string =>
  (locale && (name[locale] ?? name[locale.split(/[-_]/)[0]])) || Object.values(name)[0] || '';

const createLine = (
  cart: Cart,
  type: SessionLineItem['type'],
  description: string,
  quantity: number,
  unitCentAmount: number,
  totalCentAmount: number,
  details: Pick<SessionLineItem, 'sku' | 'imageUrl'> = {},
): SessionLineItem => {
  const money = (centAmount: number) => ({
    currency: cart.totalPrice.currencyCode,
    value: convertCTToMollieAmountValue(centAmount, cart.totalPrice.fractionDigits),
  });
  const discountCentAmount = unitCentAmount * quantity - totalCentAmount;

  // Mollie requires unitPrice * quantity - discountAmount = totalAmount
  if (discountCentAmount < 0 || (totalCentAmount < 0 && discountCentAmount !== 0)) {
    return {
      type,
      description,
      quantity: 1,
      unitPrice: money(totalCentAmount),
      totalAmount: money(totalCentAmount),
      ...details,
    };
  }

  return {
    type,
    description,
    quantity,
    unitPrice: money(unitCentAmount),
    ...(discountCentAmount > 0 ? { discountAmount: money(discountCentAmount) } : {}),
    totalAmount: money(totalCentAmount),
    ...details,
  };
};

export const createExpressLines = (cart: Cart, dynamicShipping: boolean): SessionLineItem[] => {
  const lines = cart.lineItems.map((item) =>
    createLine(
      cart,
      'physical',
      getLineDescription(item.name, cart.locale),
      item.quantity,
      item.price.value.centAmount,
      item.totalPrice.centAmount,
      {
        ...(item.variant.sku ? { sku: item.variant.sku } : {}),
        ...(item.variant.images?.[0]?.url ? { imageUrl: item.variant.images[0].url } : {}),
      },
    ),
  );

  cart.customLineItems
    .filter((item) => item.key !== MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM)
    .forEach((item) =>
      lines.push(
        createLine(
          cart,
          item.totalPrice.centAmount < 0 ? 'discount' : 'physical',
          getLineDescription(item.name, cart.locale),
          item.quantity,
          item.money.centAmount,
          item.totalPrice.centAmount,
        ),
      ),
    );

  const totalDiscount = cart.discountOnTotalPrice?.discountedAmount.centAmount;
  if (totalDiscount) {
    lines.push(createLine(cart, 'discount', MOLLIE_DISCOUNT_LINE_DESCRIPTION, 1, -totalDiscount, -totalDiscount));
  }

  const shippingInfo = cart.shippingInfo;
  if (!dynamicShipping && shippingInfo) {
    const shipping = (shippingInfo.discountedPrice?.value ?? shippingInfo.price).centAmount;
    lines.push(createLine(cart, 'shipping_fee', shippingInfo.shippingMethodName, 1, shipping, shipping));
  }

  return lines;
};

export const getExpressAmount = (cart: Cart, dynamicShipping: boolean): CentPrecisionMoney => {
  const shippingInfo = cart.shippingInfo;
  const shipping =
    dynamicShipping && shippingInfo ? (shippingInfo.discountedPrice?.value ?? shippingInfo.price).centAmount : 0;

  return {
    type: 'centPrecision',
    currencyCode: cart.totalPrice.currencyCode,
    fractionDigits: cart.totalPrice.fractionDigits,
    centAmount: cart.totalPrice.centAmount - getMollieSurchargeCentAmount(cart) - shipping,
  };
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

// The matching endpoints return exactly one rate with `isMatching`, in the cart currency
export const getMatchingShippingRate = (shippingMethod: ShippingMethod): ShippingRate | undefined =>
  shippingMethod.zoneRates
    .flatMap((zoneRate) => zoneRate.shippingRates)
    .find((shippingRate) => shippingRate.isMatching);

/**
 * commercetools marks the matching tier but returns configured prices, so tier price and `freeAbove` are applied
 * here. Undefined for tiers priced by a function.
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

export const findShippingTaxRate = (taxCategory: TaxCategory, country: string): TaxRate | undefined =>
  taxCategory.rates.find((rate) => rate.country === country && !rate.state);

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
