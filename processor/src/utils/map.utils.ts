import {
  CustomFields,
  MOLLIE_DISCOUNT_LINE_DESCRIPTION,
  MOLLIE_SHIPPING_LINE_DESCRIPTION,
  MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM,
  MOLLIE_SURCHARGE_LINE_DESCRIPTION,
} from './constant.utils';
import { logger } from './logger.utils';
import { toErrorLog } from './error.utils';
import { calculateDueDate, convertCTToMollieAmountValue, makeMollieAmount } from './mollie.utils';
import {
  CustomPaymentMethod,
  MethodsListParams,
  ParsedMethodsRequestType,
  PaymentCreateParams,
  PaymentLinkInput,
  PaymentLinkSource,
} from '../types/mollie.types';
import {
  BaseAddress,
  Cart,
  CartUpdateAction,
  CentPrecisionMoney,
  LocalizedString,
  Payment,
  TaxCategoryResourceIdentifier,
  TaxRate,
  TypedMoney,
} from '@commercetools/platform-sdk';
import CustomError from '../errors/custom.error';
import { MethodEnum } from 'mollie-api-typescript/models';
import { CreatePaymentLinkRequest } from 'mollie-api-typescript/models/operations';
import { convertCentToEUR, parseStringToJsonObject, removeEmptyProperties } from './app.utils';
import { addCustomLineItem, removeCustomLineItem } from '../commercetools/action.commercetools';

const extractMethodsRequest = (ctPayment: Payment): ParsedMethodsRequestType | undefined => {
  return parseStringToJsonObject(
    ctPayment?.custom?.fields?.[CustomFields.payment.request],
    CustomFields.payment.request,
    'SCTM - extractMethodsRequest',
    ctPayment.id,
  );
};

const buildMethodsListParams = (parsedMethodsRequest: ParsedMethodsRequestType): Partial<MethodsListParams> => {
  const { locale, billingCountry, includeWallets, orderLineCategories, issuers, pricing, sequenceType } =
    parsedMethodsRequest;

  const include = [issuers ? 'issuers' : '', pricing ? 'pricing' : ''].filter(Boolean).join(',');

  return {
    locale,
    billingCountry,
    includeWallets,
    sequenceType,
    orderLineCategories,
    ...(include && { include }),
  } as MethodsListParams;
};

export const mapCommercetoolsPaymentCustomFieldsToMollieListParams = async (
  ctPayment: Payment,
): Promise<MethodsListParams> => {
  try {
    const baseParams: MethodsListParams = {
      amount: makeMollieAmount(ctPayment.amountPlanned),
      resource: 'payments',
    };

    const parsedMethodsRequest = extractMethodsRequest(ctPayment);

    if (!parsedMethodsRequest) {
      logger.debug(
        'SCTM - field {custom.fields.sctm_payment_methods_request} not found. Returning default Mollie object',
        {
          ...baseParams,
          commerceToolsPaymentId: ctPayment.id,
        },
      );
      return baseParams;
    }

    return {
      ...baseParams,
      ...buildMethodsListParams(parsedMethodsRequest),
    };
  } catch (error: unknown) {
    logger.error(
      `SCTM - PARSING ERROR - field {custom.fields.sctm_payment_methods_request}, CommerceTools Payment ID: ${ctPayment.id}`,
      {
        commerceToolsPaymentId: ctPayment.id,
        error: toErrorLog(error),
      },
    );
    throw new CustomError(400, 'SCTM - PARSING ERROR - field {custom.fields.sctm_payment_methods_request}');
  }
};

const getShippingPrice = (cart: Cart) => {
  if (!cart?.shippingInfo?.price) {
    return null;
  }

  if (cart.shippingInfo.discountedPrice) {
    return {
      centAmount: cart.shippingInfo.discountedPrice.value.centAmount,
      fractionDigits: cart.shippingInfo.discountedPrice.value.fractionDigits,
      currencyCode: cart.shippingInfo.discountedPrice.value.currencyCode,
    };
  }

  return {
    centAmount: cart.shippingInfo.price.centAmount,
    fractionDigits: cart.shippingInfo.price.fractionDigits,
    currencyCode: cart.shippingInfo.price.currencyCode,
  };
};

const createWebhookUrl = (extensionUrl: string): string => {
  return new URL(extensionUrl).origin + '/webhook';
};

const buildBillingAddress = (method: string, paymentRequest: any): Record<string, any> => {
  const needsEmailInBillingAddress = method === CustomPaymentMethod.blik || method === MethodEnum.Przelewy24;
  const hasEmailInRequest = paymentRequest.billingEmail && !paymentRequest.billingAddress?.email;

  if (needsEmailInBillingAddress && hasEmailInRequest) {
    return {
      ...paymentRequest.billingAddress,
      email: paymentRequest.billingEmail,
    };
  }

  return paymentRequest.billingAddress ?? {};
};

const getSpecificPaymentParams = (
  method: MethodEnum | CustomPaymentMethod,
  paymentRequest: any,
  banktransferDueDate: string,
) => {
  switch (method) {
    case MethodEnum.Applepay:
      return paymentRequest.applePayPaymentToken
        ? { applePayPaymentToken: JSON.stringify(paymentRequest.applePayPaymentToken) }
        : {};
    case MethodEnum.Banktransfer:
      return {
        dueDate: calculateDueDate(banktransferDueDate),
      };
    case MethodEnum.Paypal:
      return {
        sessionId: paymentRequest.sessionId ?? '',
        digitalGoods: paymentRequest.digitalGoods ?? '',
      };
    case MethodEnum.Giftcard:
      return {
        voucherNumber: paymentRequest.voucherNumber ?? '',
        voucherPin: paymentRequest.voucherPin ?? '',
      };
    case MethodEnum.Creditcard:
      return { cardToken: paymentRequest.cardToken ?? '' };
    default:
      return {};
  }
};

const addAdditionalMollieLines = (
  mollieLines: any[],
  surchargeAmountInCent: number,
  cart: Cart,
  fractionDigits: number,
  currencyCode: string,
): void => {
  if (surchargeAmountInCent > 0) {
    mollieLines.push(
      createMollieLineForAdditionalAmount(
        MOLLIE_SURCHARGE_LINE_DESCRIPTION,
        surchargeAmountInCent,
        fractionDigits,
        currencyCode,
      ),
    );
  }

  const shippingPrice = getShippingPrice(cart);
  if (shippingPrice) {
    mollieLines.push(
      createMollieLineForAdditionalAmount(
        MOLLIE_SHIPPING_LINE_DESCRIPTION,
        shippingPrice.centAmount,
        shippingPrice.fractionDigits,
        shippingPrice.currencyCode,
      ),
    );
  }
};

export const createMollieCreatePaymentParams = (
  payment: Payment,
  extensionUrl: string,
  surchargeAmountInCent: number,
  cart: Cart,
  banktransferDueDate?: string,
): PaymentCreateParams => {
  const { amountPlanned, paymentMethodInfo } = payment;
  const [method, issuer] = paymentMethodInfo?.method?.split(',') ?? [null, null];

  const paymentRequest = parseStringToJsonObject(
    payment.custom?.fields?.[CustomFields.createPayment.request],
    CustomFields.createPayment.request,
    'SCTM - PAYMENT PROCESSING',
    payment.id,
  );

  const mollieLines = paymentRequest.lines ?? [];
  addAdditionalMollieLines(
    mollieLines,
    surchargeAmountInCent,
    cart,
    amountPlanned.fractionDigits,
    amountPlanned.currencyCode,
  );

  const createPaymentParams = {
    amount: makeMollieAmount(amountPlanned, surchargeAmountInCent),
    description: paymentRequest.description ?? '',
    redirectUrl: paymentRequest.redirectUrl ?? null,
    webhookUrl: createWebhookUrl(extensionUrl),
    billingAddress: method ? buildBillingAddress(method, paymentRequest) : {},
    shippingAddress: paymentRequest.shippingAddress ?? {},
    locale: paymentRequest.locale ?? null,
    method: method as MethodEnum,
    issuer: issuer ?? '',
    restrictPaymentMethodsToCountry: paymentRequest.restrictPaymentMethodsToCountry ?? null,
    metadata: paymentRequest.metadata ?? null,
    applicationFee: paymentRequest.applicationFee ?? {},
    include: paymentRequest.include ?? '',
    captureMode: paymentRequest.captureMode ?? '',
    lines: mollieLines,
    ...getSpecificPaymentParams(method as MethodEnum, paymentRequest, banktransferDueDate ?? ''),
  };

  return removeEmptyProperties(createPaymentParams) as PaymentCreateParams;
};

const DAY_IN_MS = 24 * 60 * 60 * 1000;

export const createPaymentLinkWebhookUrl = (extensionUrl: string, ctPaymentId: string): string => {
  const url = new URL(createWebhookUrl(extensionUrl));
  url.searchParams.set('ctPaymentId', ctPaymentId);

  return url.toString();
};

export const createPaymentLinkIdempotencyKey = (ctPaymentId: string, idempotencySource: string): string =>
  `${ctPaymentId}_${idempotencySource}`;

export const createMolliePaymentLinkParams = (input: PaymentLinkInput): CreatePaymentLinkRequest => {
  const { source, settings } = input;
  const validFrom = input.validFrom ? new Date(input.validFrom).getTime() : Date.now();
  const requestBody = {
    amount: source.amount,
    description: source.description,
    reusable: false,
    expiresAt: new Date(validFrom + settings.validityDays * DAY_IN_MS).toISOString(),
    redirectUrl: settings.redirectUrl,
    webhookUrl: createPaymentLinkWebhookUrl(input.extensionUrl, input.ctPaymentId),
    lines: source.lines,
    billingAddress: source.billingAddress,
    shippingAddress: source.shippingAddress,
  };

  return {
    idempotencyKey: createPaymentLinkIdempotencyKey(input.ctPaymentId, input.idempotencySource),
    requestBody: removeEmptyProperties(requestBody),
  } as CreatePaymentLinkRequest;
};

const isSurchargeLine = (line: unknown): boolean =>
  (line as { description?: string }).description === MOLLIE_SURCHARGE_LINE_DESCRIPTION;

export const removeSurchargeFromLinkSource = (
  source: PaymentLinkSource,
  amountPlanned: CentPrecisionMoney,
): PaymentLinkSource => ({
  ...source,
  amount: makeMollieAmount(amountPlanned),
  lines: source.lines?.filter((line) => !isSurchargeLine(line)),
});

type CartLine = {
  type?: string;
  description: string;
  quantity: number;
  total: TypedMoney;
  taxRate?: TaxRate;
  sku?: string;
};

const toMollieAmount = (money: TypedMoney, centAmount: number) => ({
  currency: money.currencyCode,
  value: convertCTToMollieAmountValue(centAmount, money.fractionDigits),
});

const localizedName = (name: LocalizedString, locale?: string): string =>
  (locale && name[locale]) || Object.values(name)[0];

const grossTotal = (item: { totalPrice: TypedMoney; taxedPrice?: { totalGross: TypedMoney } }): TypedMoney =>
  item.taxedPrice?.totalGross ?? item.totalPrice;

const collectCartLines = (cart: Cart): CartLine[] => {
  const lines: CartLine[] = [
    ...cart.lineItems.map((item) => ({
      description: localizedName(item.name, cart.locale),
      quantity: item.quantity,
      total: grossTotal(item),
      taxRate: item.taxRate,
      sku: item.variant?.sku,
    })),
    ...cart.customLineItems
      .filter((item) => item.key !== MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM)
      .map((item) => ({
        description: localizedName(item.name, cart.locale),
        quantity: item.quantity,
        total: grossTotal(item),
        taxRate: item.taxRate,
      })),
  ];

  const shipping = cart.shippingInfo;
  if (shipping) {
    lines.push({
      type: 'shipping_fee',
      description: MOLLIE_SHIPPING_LINE_DESCRIPTION,
      quantity: 1,
      total: shipping.taxedPrice?.totalGross ?? shipping.discountedPrice?.value ?? shipping.price,
      taxRate: shipping.taxRate,
    });
  }

  const discount = cart.discountOnTotalPrice;
  if (discount) {
    const amount = discount.discountedGrossAmount ?? discount.discountedAmount;
    lines.push({
      type: 'discount',
      description: MOLLIE_DISCOUNT_LINE_DESCRIPTION,
      quantity: 1,
      total: { ...amount, centAmount: -amount.centAmount },
    });
  }

  return lines;
};

const toMollieLine = ({ type, description, quantity, total, taxRate, sku }: CartLine): object => {
  const unitCents = Math.ceil(total.centAmount / quantity);
  const discountCents = unitCents * quantity - total.centAmount;
  const vatCents = taxRate && Math.round((total.centAmount * taxRate.amount) / (1 + taxRate.amount));

  return removeEmptyProperties({
    type,
    description,
    quantity,
    unitPrice: toMollieAmount(total, unitCents),
    discountAmount: discountCents ? toMollieAmount(total, discountCents) : undefined,
    totalAmount: toMollieAmount(total, total.centAmount),
    vatRate: taxRate ? (taxRate.amount * 100).toFixed(2) : undefined,
    vatAmount: vatCents === undefined ? undefined : toMollieAmount(total, vatCents),
    sku,
  });
};

export const createMollieLinesFromCart = (cart: Cart, amountPlanned: CentPrecisionMoney): object[] | undefined => {
  const lines = collectCartLines(cart);
  const linesTotal = lines.reduce((sum, line) => sum + line.total.centAmount, 0);

  return linesTotal === amountPlanned.centAmount ? lines.map(toMollieLine) : undefined;
};

export const createMollieAddressFromCart = (address?: BaseAddress, fallbackEmail?: string): object | undefined => {
  if (!address) {
    return undefined;
  }

  return removeEmptyProperties({
    givenName: address.firstName,
    familyName: address.lastName,
    organizationName: address.company,
    streetAndNumber: [address.streetName, address.streetNumber].filter(Boolean).join(' '),
    streetAdditionalInfo: address.additionalStreetInfo,
    postalCode: address.postalCode,
    city: address.city,
    region: address.region ?? address.state,
    country: address.country,
    phone: address.phone ?? address.mobile,
    email: address.email ?? fallbackEmail,
  });
};

export const createCartUpdateActions = (
  cart: Cart,
  ctPayment: Payment,
  surchargeAmountInCent: number,
): CartUpdateAction[] => {
  const mollieSurchargeCustomLine = cart.customLineItems.find((item) => {
    return item.key === MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM;
  });

  const updateActions: CartUpdateAction[] = [];

  if (mollieSurchargeCustomLine) {
    updateActions.push(removeCustomLineItem(mollieSurchargeCustomLine.id));
  }

  if (surchargeAmountInCent > 0) {
    const name = {
      en: MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM,
      de: MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM,
    };

    const money = {
      centAmount: surchargeAmountInCent,
      currencyCode: ctPayment.amountPlanned.currencyCode,
    };

    const slug = MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM;
    const taxCategory = cart.shippingInfo?.taxCategory?.id
      ? ({
          id: cart.shippingInfo.taxCategory?.id,
        } as TaxCategoryResourceIdentifier)
      : undefined;

    updateActions.push(addCustomLineItem(name, 1, money, slug, taxCategory));
  }

  return updateActions;
};

export const createMollieLineForAdditionalAmount = (
  description: string,
  amountInCent: number,
  fractionDigits: number,
  currency: string,
  quantity: number = 1,
  quantityUnit: string = 'pcs',
) => {
  const unitPrice = {
    currency,
    value: convertCentToEUR(amountInCent, fractionDigits).toFixed(2),
  };

  return {
    description,
    quantity,
    quantityUnit,
    unitPrice: unitPrice,
    totalAmount: unitPrice,
  };
};
