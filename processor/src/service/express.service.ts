import { randomBytes, randomUUID } from 'node:crypto';
import {
  Cart,
  CartUpdateAction,
  Extension,
  Payment,
  PaymentUpdateAction,
  ShippingMethod,
  Transaction,
} from '@commercetools/platform-sdk';
import { HttpDestination } from '@commercetools/platform-sdk/dist/declarations/src/generated/models/extension';
import { PaymentResponse as MPayment, PaymentResponseStatus } from 'mollie-api-typescript/models';
import { ControllerResponseType } from '../types/controller.types';
import { CTTransactionState, CTTransactionType, molliePaymentToCTStatusMap } from '../types/commercetools.types';
import {
  ExpressSessionResponse,
  MollieAddress,
  ShippingCallbackOption,
  ShippingCallbackRequest,
  ShippingCallbackResponse,
} from '../types/express.types';
import {
  ConnectorActions,
  CustomFields,
  EXPRESS_LOG_PREFIX,
  ExpressInterfaceInteractionTypes,
  MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM,
} from '../utils/constant.utils';
import { logger } from '../utils/logger.utils';
import { makeCTMoney } from '../utils/mollie.utils';
import {
  createMollieSessionParams,
  createSessionFingerprint,
  createShippingCallbackUrl,
  findShippingTaxRate,
  getCartValueCentAmount,
  getExpressAddresses,
  getExpressSessionResponse,
  getMatchingShippingRate,
  getShippingRateCentAmount,
  hashCallbackToken,
  isExpressSessionMetadata,
  isReusableSession,
  isValidCallbackToken,
  isValidCTId,
  isValidShippingCallbackRequest,
  mapShippingMethodToOption,
  parseExpressSessionRequest,
  parseShippingReference,
} from '../utils/express.utils';
import { createMollieSession, getPaymentLineReferences } from '../mollie/payment.mollie';
import { getPaymentExtension } from '../commercetools/extensions.commercetools';
import { findCartWithPayments, getCartFromPayment, updateCart } from '../commercetools/cart.commercetools';
import { getPaymentById as getCTPaymentById, updatePayment } from '../commercetools/payment.commercetools';
import { getShippingMethodsMatchingCartLocation } from '../commercetools/shippingMethod.commercetools';
import { addInterfaceInteraction, removeCustomLineItem, setCustomFields } from '../commercetools/action.commercetools';
import CustomError from '../errors/custom.error';

const WEBHOOK_PATH = '/webhook';

const WRITE_BACK_STATUSES: string[] = [
  PaymentResponseStatus.Paid,
  PaymentResponseStatus.Authorized,
  PaymentResponseStatus.Pending,
  PaymentResponseStatus.Open,
];

const getExtensionUrl = async (): Promise<string> =>
  (((await getPaymentExtension()) as Extension)?.destination as HttpDestination).url;

/**
 * Creates a session with a new `sessionRef` or returns the stored one while cart and request are unchanged.
 */
export const handleCreateExpressSession = async (ctPayment: Payment): Promise<ControllerResponseType> => {
  const request = parseExpressSessionRequest(ctPayment);
  const shipping = request.shipping ?? 'none';

  const cart = await getCartFromPayment(ctPayment.id, { expandPayments: true });

  if (findPaidPayment(getCartPayments(cart, ctPayment))) {
    throw new CustomError(400, `${EXPRESS_LOG_PREFIX} - A payment of the cart already has a successful transaction`);
  }

  const extensionUrl = await getExtensionUrl();

  if (cart.totalPrice.currencyCode !== ctPayment.amountPlanned.currencyCode) {
    throw new CustomError(400, `${EXPRESS_LOG_PREFIX} - Cart and payment currencies differ`);
  }

  if (cart.shippingMode === 'Multiple') {
    throw new CustomError(400, `${EXPRESS_LOG_PREFIX} - Express requires a cart with shipping mode Single`);
  }

  const sessionRef = randomUUID();
  const callbackToken = shipping === 'dynamic' ? randomBytes(32).toString('hex') : undefined;

  const params = createMollieSessionParams(ctPayment, cart, request, {
    webhookUrl: new URL(extensionUrl).origin + WEBHOOK_PATH,
    sessionRef,
    callbackUrl: callbackToken ? createShippingCallbackUrl(extensionUrl, ctPayment.id, callbackToken) : undefined,
  });

  const fingerprint = createSessionFingerprint(params);
  const storedSession = getExpressSessionResponse(ctPayment);

  if (isReusableSession(ctPayment, storedSession, fingerprint)) {
    logger.debug(
      `${EXPRESS_LOG_PREFIX} - Reusing session ${storedSession.sessionId}, CommerceTools Payment ID: ${ctPayment.id}`,
    );

    return {
      statusCode: 200,
      actions: [setCustomFields(CustomFields.express.session.request, '')],
    };
  }

  const session = await createMollieSession(params);
  const createdAt = session.createdAt ?? new Date().toISOString();

  const response: ExpressSessionResponse = {
    sessionId: session.id,
    clientAccessToken: session.clientAccessToken,
    sessionRef,
    amount: session.amount ?? params.amount,
    shipping,
    createdAt,
    ...(callbackToken ? { callbackTokenHash: hashCallbackToken(callbackToken) } : {}),
    fingerprint,
  };

  const amountPlanned = makeCTMoney(response.amount);
  const amountActions: PaymentUpdateAction[] =
    amountPlanned.centAmount !== ctPayment.amountPlanned.centAmount ||
    amountPlanned.currencyCode !== ctPayment.amountPlanned.currencyCode
      ? [{ action: 'changeAmountPlanned', amount: amountPlanned }]
      : [];

  return {
    statusCode: 201,
    actions: [
      ...amountActions,
      setCustomFields(CustomFields.express.session.response, JSON.stringify(response)),
      setCustomFields(CustomFields.express.session.request, ''),
      addInterfaceInteraction({
        sctm_action_type: ConnectorActions.CreateExpressSession,
        sctm_request: JSON.stringify({ amount: params.amount, shipping, sessionRef }),
        sctm_response: JSON.stringify({ sessionId: session.id, status: session.status }),
        sctm_id: randomUUID(),
        sctm_created_at: createdAt,
      }),
    ],
  };
};

const flag = (
  type: (typeof ExpressInterfaceInteractionTypes)[keyof typeof ExpressInterfaceInteractionTypes],
  molliePayment: MPayment,
  details: Record<string, unknown>,
): PaymentUpdateAction =>
  addInterfaceInteraction({
    sctm_action_type: type,
    sctm_request: JSON.stringify({ molliePaymentId: molliePayment.id, status: molliePayment.status }),
    sctm_response: JSON.stringify(details),
    sctm_id: randomUUID(),
  }) as PaymentUpdateAction;

const hasFlag = (ctPayment: Payment, type: string, molliePaymentId: string): boolean =>
  (ctPayment.interfaceInteractions ?? []).some(
    (interaction) =>
      interaction.fields?.[CustomFields.createPayment.interfaceInteraction.fields.actionType] === type &&
      String(interaction.fields?.[CustomFields.createPayment.interfaceInteraction.fields.request] ?? '').includes(
        molliePaymentId,
      ),
  );

const isPaidTransaction = (transaction: Transaction): boolean =>
  (transaction.type === CTTransactionType.Charge || transaction.type === CTTransactionType.Authorization) &&
  transaction.state === CTTransactionState.Success;

const getCartPayments = (cart: Cart | undefined, ctPayment: Payment): Payment[] => [
  ctPayment,
  ...(cart?.paymentInfo?.payments ?? [])
    .map((reference) => reference.obj)
    .filter((payment): payment is Payment => !!payment && payment.id !== ctPayment.id),
];

const findPaidPayment = (
  payments: Payment[],
  exceptMolliePaymentId?: string,
): { ctPaymentId: string; transaction: Transaction } | undefined => {
  for (const payment of payments) {
    const transaction = payment.transactions.find(
      (candidate) =>
        isPaidTransaction(candidate) &&
        (exceptMolliePaymentId === undefined || candidate.interactionId !== exceptMolliePaymentId),
    );

    if (transaction) {
      return { ctPaymentId: payment.id, transaction };
    }
  }

  return undefined;
};

export const getDuplicatePaymentFlag = async (
  ctPayment: Payment,
  molliePayment: MPayment,
  cartPayments?: Payment[],
): Promise<PaymentUpdateAction[]> => {
  if (
    molliePaymentToCTStatusMap[molliePayment.status] !== CTTransactionState.Success ||
    ctPayment.transactions.some(
      (transaction) => transaction.interactionId === molliePayment.id && isPaidTransaction(transaction),
    ) ||
    hasFlag(ctPayment, ExpressInterfaceInteractionTypes.duplicatePayment, molliePayment.id)
  ) {
    return [];
  }

  const payments = cartPayments ?? getCartPayments(await findCartWithPayments(ctPayment.id), ctPayment);
  const paid = findPaidPayment(payments, molliePayment.id);
  if (!paid) {
    return [];
  }

  logger.error(
    `${EXPRESS_LOG_PREFIX} - Payment ${molliePayment.id} paid after ${paid.transaction.interactionId}, CommerceTools Payment ID: ${ctPayment.id}`,
  );

  return [
    flag(ExpressInterfaceInteractionTypes.duplicatePayment, molliePayment, {
      paidInteractionId: paid.transaction.interactionId,
      paidCtPaymentId: paid.ctPaymentId,
      amount: molliePayment.amount,
    }),
  ];
};

// The SDK strips `reference` from payment lines, so they are read from the API directly.
const getShippingFeeReference = async (molliePayment: MPayment): Promise<string | undefined> => {
  if (!(molliePayment.lines ?? []).some((line) => line.type === 'shipping_fee')) {
    return undefined;
  }

  const lines = await getPaymentLineReferences(molliePayment.id);

  return lines.find((line) => line.type === 'shipping_fee' && line.reference)?.reference;
};

const createCustomerDataActions = (cart: Cart, molliePayment: MPayment): CartUpdateAction[] => {
  const { email, billing, shipping } = getExpressAddresses(
    molliePayment.billingAddress as MollieAddress | undefined,
    molliePayment.shippingAddress as MollieAddress | undefined,
  );

  const actions: CartUpdateAction[] = [];

  if (email && email !== cart.customerEmail) {
    actions.push({ action: 'setCustomerEmail', email });
  }

  if (shipping) {
    actions.push({ action: 'setShippingAddress', address: shipping });
  }

  if (billing) {
    actions.push({ action: 'setBillingAddress', address: billing });
  }

  const surcharge = cart.customLineItems.find((item) => item.key === MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM);
  if (surcharge) {
    actions.push(removeCustomLineItem(surcharge.id));
  }

  return actions;
};

const createShippingMethodAction = async (molliePayment: MPayment): Promise<CartUpdateAction | undefined> => {
  const shippingMethod = parseShippingReference(await getShippingFeeReference(molliePayment));

  return shippingMethod
    ? { action: 'setShippingMethod', shippingMethod: { typeId: 'shipping-method', ...shippingMethod } }
    : undefined;
};

/**
 * Retries once on a version conflict. Only for set actions, which are safe to repeat on a newer version.
 */
const updateCartWithRetry = async (cart: Cart, actions: CartUpdateAction[]): Promise<Cart> => {
  try {
    return await updateCart(cart, actions);
  } catch (error: any) {
    const currentVersion = error?.body?.errors?.[0]?.currentVersion;

    if ((error?.statusCode ?? error?.status) !== 409 || typeof currentVersion !== 'number') {
      throw error;
    }

    logger.warn(
      `${EXPRESS_LOG_PREFIX} - Cart version conflict, retrying with version ${currentVersion}, cart ID: ${cart.id}`,
    );

    return await updateCart({ ...cart, version: currentVersion }, actions);
  }
};

const logWriteBackError = (ctPayment: Payment, step: string, error: any) =>
  logger.error(
    `${EXPRESS_LOG_PREFIX} - Failed to write back ${step} to cart, CommerceTools Payment ID: ${ctPayment.id}`,
    {
      error: error?.message,
    },
  );

/**
 * Two updates, so a rejected shipping method does not block email and addresses. Failures are flagged on the
 * payment instead of thrown: the transaction must be booked in any case.
 */
const writeBackToCart = async (
  ctPayment: Payment,
  molliePayment: MPayment,
  foundCart: Cart | undefined,
): Promise<PaymentUpdateAction[]> => {
  const flags: PaymentUpdateAction[] = [];

  if (!foundCart) {
    logger.error(`${EXPRESS_LOG_PREFIX} - No cart for the payment, CommerceTools Payment ID: ${ctPayment.id}`);
    return [flag(ExpressInterfaceInteractionTypes.writeBackFailed, molliePayment, { error: 'Cart not found' })];
  }

  let cart = foundCart;

  if (cart.cartState !== 'Active') {
    return [flag(ExpressInterfaceInteractionTypes.writeBackFailed, molliePayment, { cartState: cart.cartState })];
  }

  try {
    const actions = createCustomerDataActions(cart, molliePayment);

    if (actions.length) {
      cart = await updateCartWithRetry(cart, actions);
    }
  } catch (error: any) {
    logWriteBackError(ctPayment, 'customerData', error);
    flags.push(
      flag(ExpressInterfaceInteractionTypes.writeBackFailed, molliePayment, {
        step: 'customerData',
        error: error?.message,
      }),
    );

    return flags;
  }

  try {
    const shippingMethodAction = await createShippingMethodAction(molliePayment);

    if (shippingMethodAction) {
      cart = await updateCartWithRetry(cart, [shippingMethodAction]);
    }
  } catch (error: any) {
    logWriteBackError(ctPayment, 'shippingMethod', error);
    flags.push(
      flag(ExpressInterfaceInteractionTypes.writeBackFailed, molliePayment, {
        step: 'shippingMethod',
        error: error?.message,
      }),
    );
  }

  // Flag only: the payment is already made, the merchant decides about a refund.
  const paid = makeCTMoney(molliePayment.amount);

  if (cart.totalPrice.centAmount !== paid.centAmount || cart.totalPrice.currencyCode !== paid.currencyCode) {
    logger.warn(
      `${EXPRESS_LOG_PREFIX} - Cart total differs from paid amount, CommerceTools Payment ID: ${ctPayment.id}`,
    );
    flags.push(
      flag(ExpressInterfaceInteractionTypes.amountMismatch, molliePayment, {
        cartTotal: cart.totalPrice,
        paid,
      }),
    );
  }

  return flags;
};

/**
 * An `Initial` Charge would make the extension create a second Mollie payment, so non-final states are `Pending`.
 */
const getExpressTransactionState = (status: string): CTTransactionState => {
  const state = molliePaymentToCTStatusMap[status];

  return !state || state === CTTransactionState.Initial ? CTTransactionState.Pending : state;
};

/**
 * Express payment linking: books the first webhook of an Express payment, found through `metadata.ctPaymentId`.
 *
 * @returns `undefined` when the regular webhook flow applies.
 */
export const handleExpressPaymentWebhook = async (molliePayment: MPayment): Promise<boolean | undefined> => {
  const metadata = molliePayment.metadata;
  if (!isExpressSessionMetadata(metadata)) {
    return undefined;
  }

  const ctPayment = await getCTPaymentById(metadata.ctPaymentId);
  if (!ctPayment) {
    return undefined;
  }

  if (ctPayment.transactions.some((transaction) => transaction.interactionId === molliePayment.id)) {
    return undefined;
  }

  if (!ctPayment.custom?.fields?.[CustomFields.express.session.response]) {
    return undefined;
  }

  const session = getExpressSessionResponse(ctPayment);
  if (!session) {
    if (!hasFlag(ctPayment, ExpressInterfaceInteractionTypes.unreadableSession, molliePayment.id)) {
      await updatePayment(ctPayment, [
        flag(ExpressInterfaceInteractionTypes.unreadableSession, molliePayment, { amount: molliePayment.amount }),
      ]);
    }

    return true;
  }

  if (session.sessionRef !== metadata.sessionRef) {
    logger.error(
      `${EXPRESS_LOG_PREFIX} - Payment ${molliePayment.id} belongs to an outdated session, CommerceTools Payment ID: ${ctPayment.id}`,
    );

    if (!hasFlag(ctPayment, ExpressInterfaceInteractionTypes.stalePayment, molliePayment.id)) {
      await updatePayment(ctPayment, [
        flag(ExpressInterfaceInteractionTypes.stalePayment, molliePayment, {
          sessionRef: metadata.sessionRef,
          currentSessionRef: session.sessionRef,
          amount: molliePayment.amount,
        }),
      ]);
    }

    return true;
  }

  const cart = await findCartWithPayments(ctPayment.id);
  const cartPayments = getCartPayments(cart, ctPayment);
  const paidPayment = findPaidPayment(cartPayments, molliePayment.id);
  const duplicateFlag = await getDuplicatePaymentFlag(ctPayment, molliePayment, cartPayments);

  // A second successful transaction on the same payment would make refunds ambiguous.
  if (paidPayment?.ctPaymentId === ctPayment.id) {
    if (duplicateFlag.length) {
      await updatePayment(ctPayment, duplicateFlag);
    }

    return true;
  }

  const actions: PaymentUpdateAction[] = [...duplicateFlag];

  if (!paidPayment && WRITE_BACK_STATUSES.includes(molliePayment.status)) {
    actions.push(...(await writeBackToCart(ctPayment, molliePayment, cart)));
  }

  const paid = makeCTMoney(molliePayment.amount);

  if (
    paid.centAmount !== ctPayment.amountPlanned.centAmount ||
    paid.currencyCode !== ctPayment.amountPlanned.currencyCode
  ) {
    actions.push({
      action: 'changeAmountPlanned',
      amount: { centAmount: paid.centAmount, currencyCode: paid.currencyCode },
    });
  }

  const wallet = molliePayment.details?.wallet;
  actions.push({ action: 'setMethodInfoMethod', method: wallet ?? molliePayment.method ?? '' });

  const isAuthorization =
    molliePayment.status === PaymentResponseStatus.Authorized || molliePayment.captureMode === 'manual';

  actions.push({
    action: 'addTransaction',
    transaction: {
      type: isAuthorization ? CTTransactionType.Authorization : CTTransactionType.Charge,
      amount: { centAmount: paid.centAmount, currencyCode: paid.currencyCode },
      state: getExpressTransactionState(molliePayment.status),
      interactionId: molliePayment.id,
      timestamp: molliePayment.createdAt,
    },
  });

  logger.info(
    `${EXPRESS_LOG_PREFIX} - Adding transaction for ${molliePayment.id}, CommerceTools Payment ID: ${ctPayment.id}`,
  );

  await updatePayment(ctPayment, actions);

  return true;
};

const unsupported = (detail: string): ShippingCallbackResponse => ({
  statusCode: 422,
  body: { type: 'https://docs.mollie.com/reference/errors/unsupported-address', status: 422, detail },
});

/**
 * Prices a method like the cart will after `setShippingMethod`: matching tier and `freeAbove`.
 * Express supports prices including tax only: the cart total keeps a net shipping price net, the wallet would charge it gross.
 */
const getShippingOption = (
  cart: Cart,
  shippingMethod: ShippingMethod,
  country: string,
): ShippingCallbackOption | undefined => {
  const rate = getMatchingShippingRate(shippingMethod);
  const centAmount = rate ? getShippingRateCentAmount(rate, getCartValueCentAmount(cart)) : undefined;

  if (!rate || centAmount === undefined) {
    logger.warn(`${EXPRESS_LOG_PREFIX} - Shipping method ${shippingMethod.id} has no price for the cart, not offered`);
    return undefined;
  }

  if (cart.taxMode === 'Platform' && shippingMethod.taxCategory) {
    const taxCategory = shippingMethod.taxCategory.obj;

    if (!taxCategory) {
      logger.warn(
        `${EXPRESS_LOG_PREFIX} - Tax category of shipping method ${shippingMethod.id} not expanded, shipping price taken as configured`,
      );
    } else {
      const taxRate = findShippingTaxRate(taxCategory, country);

      if (!taxRate) {
        logger.warn(
          `${EXPRESS_LOG_PREFIX} - Shipping method ${shippingMethod.id} has no tax rate for ${country}, not offered`,
        );
        return undefined;
      }

      if (!taxRate.includedInPrice) {
        logger.warn(
          `${EXPRESS_LOG_PREFIX} - Shipping method ${shippingMethod.id} has a net tax rate for ${country}, not offered`,
        );
        return undefined;
      }
    }
  }

  return mapShippingMethodToOption(shippingMethod, centAmount, rate.price, cart.locale);
};

/**
 * Mollie does not sign the callback, so the per-session token in the callback URL authenticates it.
 * The callback never changes the cart: shipping methods are matched by cart and wallet country, so
 * predicates on `shippingAddress` see the address stored on the cart.
 */
export const handleExpressShippingCallback = async (
  body: unknown,
  ctPaymentId: unknown,
  callbackToken: unknown,
): Promise<ShippingCallbackResponse> => {
  if (!isValidShippingCallbackRequest(body)) {
    throw new CustomError(400, `${EXPRESS_LOG_PREFIX} - Invalid shipping callback request`);
  }

  const { sessionId, shippingAddress } = body as ShippingCallbackRequest;

  const ctPayment = isValidCTId(ctPaymentId) ? await getCTPaymentById(ctPaymentId) : undefined;
  const session = ctPayment ? getExpressSessionResponse(ctPayment) : undefined;

  if (
    !ctPayment ||
    !session ||
    session.sessionId !== sessionId ||
    session.shipping !== 'dynamic' ||
    !isValidCallbackToken(callbackToken, session.callbackTokenHash)
  ) {
    logger.warn(`${EXPRESS_LOG_PREFIX} - Rejected shipping callback for unknown session or invalid token`);
    throw new CustomError(404, `${EXPRESS_LOG_PREFIX} - Unknown session`);
  }

  const { country } = shippingAddress;
  const cart = await getCartFromPayment(ctPayment.id);
  const shippingMethods = await getShippingMethodsMatchingCartLocation(cart.id, country);

  const options = shippingMethods
    .map((shippingMethod) => getShippingOption(cart, shippingMethod, country))
    .filter((option) => option !== undefined);

  if (!options.length) {
    return unsupported(`No shipping method available for ${country}`);
  }

  return { statusCode: 200, body: { options } };
};
