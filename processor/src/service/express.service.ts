import { randomBytes, randomUUID } from 'node:crypto';
import {
  BaseAddress,
  Cart,
  CartUpdateAction,
  Extension,
  Payment,
  PaymentUpdateAction,
  ShippingMethod,
  TaxCategory,
} from '@commercetools/platform-sdk';
import { HttpDestination } from '@commercetools/platform-sdk/dist/declarations/src/generated/models/extension';
import { PaymentResponse as MPayment, PaymentResponseStatus } from 'mollie-api-typescript/models';
import { ControllerResponseType } from '../types/controller.types';
import { CTTransactionState, CTTransactionType, molliePaymentToCTStatusMap } from '../types/commercetools.types';
import {
  ExpressCartMode,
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
} from '../utils/constant.utils';
import { logger } from '../utils/logger.utils';
import { makeCTMoney } from '../utils/mollie.utils';
import {
  createMollieSessionParams,
  createShippingCallbackUrl,
  findShippingTaxRate,
  getCartValueCentAmount,
  getExpressAddresses,
  getExpressSessionResponse,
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
} from '../utils/express.utils';
import { createMollieSession, getPaymentLineReferences } from '../mollie/payment.mollie';
import { getPaymentExtension } from '../commercetools/extensions.commercetools';
import { getCartFromPayment, updateCart } from '../commercetools/cart.commercetools';
import { getPaymentById as getCTPaymentById, updatePayment } from '../commercetools/payment.commercetools';
import {
  getShippingMethodsMatchingCart,
  getShippingMethodsMatchingCartLocation,
  getTaxCategoryById,
} from '../commercetools/shippingMethod.commercetools';
import { addInterfaceInteraction, setCustomFields } from '../commercetools/action.commercetools';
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
 * Every call creates a new session with a new `sessionRef`, so a changed cart sends the request again.
 */
export const handleCreateExpressSession = async (ctPayment: Payment): Promise<ControllerResponseType> => {
  const request = parseExpressSessionRequest(ctPayment);

  const hasOpenOrPaidTransaction = ctPayment.transactions.some(
    (transaction) =>
      (transaction.type === CTTransactionType.Charge || transaction.type === CTTransactionType.Authorization) &&
      (transaction.state === CTTransactionState.Success || transaction.state === CTTransactionState.Pending),
  );

  if (hasOpenOrPaidTransaction) {
    throw new CustomError(400, `${EXPRESS_LOG_PREFIX} - Payment already has a pending or successful transaction`);
  }

  const shipping = request.shipping ?? 'none';
  const cartMode = request.cartMode ?? 'shared';

  const extensionUrl = await getExtensionUrl();
  const cart = await getCartFromPayment(ctPayment.id);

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

  const session = await createMollieSession(params);
  const createdAt = session.createdAt ?? new Date().toISOString();

  const response: ExpressSessionResponse = {
    sessionId: session.id,
    clientAccessToken: session.clientAccessToken,
    sessionRef,
    amount: session.amount ?? params.amount,
    shipping,
    cartMode,
    createdAt,
    ...(callbackToken ? { callbackTokenHash: hashCallbackToken(callbackToken) } : {}),
  };

  return {
    statusCode: 201,
    actions: [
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
const writeBackToCart = async (ctPayment: Payment, molliePayment: MPayment): Promise<PaymentUpdateAction[]> => {
  const flags: PaymentUpdateAction[] = [];
  let cart: Cart;

  try {
    cart = await getCartFromPayment(ctPayment.id);
  } catch (error: any) {
    logWriteBackError(ctPayment, 'customerData', error);
    return [flag(ExpressInterfaceInteractionTypes.writeBackFailed, molliePayment, { error: error?.message })];
  }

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

  const actions: PaymentUpdateAction[] = [];

  if (WRITE_BACK_STATUSES.includes(molliePayment.status)) {
    actions.push(...(await writeBackToCart(ctPayment, molliePayment)));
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
  body: { type: 'unsupported-address', detail },
});

/**
 * Loads each tax category once per callback; undefined if it cannot be read (no `view_tax_categories` scope).
 */
const createTaxCategoryLoader = () => {
  const taxCategories = new Map<string, Promise<TaxCategory | undefined>>();

  return (id: string): Promise<TaxCategory | undefined> => {
    if (!taxCategories.has(id)) {
      taxCategories.set(
        id,
        getTaxCategoryById(id).catch((error: any) => {
          logger.warn(
            `${EXPRESS_LOG_PREFIX} - Tax category ${id} could not be read, shipping price taken as configured`,
            {
              error: error?.message,
            },
          );
          return undefined;
        }),
      );
    }

    return taxCategories.get(id) as Promise<TaxCategory | undefined>;
  };
};

const createPartialShippingAddress = (
  shippingAddress: ShippingCallbackRequest['shippingAddress'],
  state: string | undefined,
): BaseAddress => {
  const address: BaseAddress = {
    country: shippingAddress.country,
    state,
    region: state,
    city: shippingAddress.city?.trim(),
    postalCode: shippingAddress.postalCode?.trim(),
  };

  return Object.fromEntries(Object.entries(address).filter(([, value]) => !!value)) as BaseAddress;
};

/**
 * `dedicated` writes the wallet address to the cart, so address predicates apply; `shared` leaves the cart unchanged.
 * No retry without state: commercetools falls back to country-wide zones itself.
 */
const findShippingMethods = async (
  cart: Cart,
  cartMode: ExpressCartMode | undefined,
  shippingAddress: ShippingCallbackRequest['shippingAddress'],
  state: string | undefined,
): Promise<{ cart: Cart; shippingMethods: ShippingMethod[] }> => {
  if (cartMode === 'dedicated' && cart.cartState === 'Active') {
    try {
      const updatedCart = await updateCartWithRetry(cart, [
        { action: 'setShippingAddress', address: createPartialShippingAddress(shippingAddress, state) },
      ]);

      return { cart: updatedCart, shippingMethods: await getShippingMethodsMatchingCart(updatedCart.id) };
    } catch (error: any) {
      logger.warn(
        `${EXPRESS_LOG_PREFIX} - Dedicated cart ${cart.id} could not be updated, shipping methods matched without the address`,
        { error: error?.message },
      );
    }
  }

  return {
    cart,
    shippingMethods: await getShippingMethodsMatchingCartLocation(cart.id, shippingAddress.country, state),
  };
};

/**
 * Prices a method like the cart will after `setShippingMethod`: matching tier, `freeAbove`, tax on net rates.
 */
const getShippingOption = async (
  cart: Cart,
  shippingMethod: ShippingMethod,
  country: string,
  state: string | undefined,
  loadTaxCategory: (id: string) => Promise<TaxCategory | undefined>,
): Promise<ShippingCallbackOption | undefined> => {
  const rate = getMatchingShippingRate(shippingMethod, cart.totalPrice.currencyCode);
  const centAmount = rate ? getShippingRateCentAmount(rate, getCartValueCentAmount(cart)) : undefined;

  if (!rate || centAmount === undefined) {
    logger.warn(`${EXPRESS_LOG_PREFIX} - Shipping method ${shippingMethod.id} has no price for the cart, not offered`);
    return undefined;
  }

  let grossCentAmount = centAmount;
  const taxCategoryId = shippingMethod.taxCategory?.id;

  if (cart.taxMode === 'Platform' && taxCategoryId) {
    const taxCategory = await loadTaxCategory(taxCategoryId);

    if (taxCategory) {
      const taxRate = findShippingTaxRate(taxCategory, country, state);

      if (!taxRate) {
        logger.warn(
          `${EXPRESS_LOG_PREFIX} - Shipping method ${shippingMethod.id} has no tax rate for ${country}, not offered`,
        );
        return undefined;
      }

      grossCentAmount = getGrossShippingCentAmount(centAmount, taxRate, cart.taxRoundingMode);
    }
  }

  return mapShippingMethodToOption(shippingMethod, grossCentAmount, rate.price, cart.locale);
};

/**
 * Mollie does not sign the callback, so the per-session token in the callback URL authenticates it.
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

  const state = shippingAddress.region?.trim() || undefined;
  const { cart, shippingMethods } = await findShippingMethods(
    await getCartFromPayment(ctPayment.id),
    session.cartMode,
    shippingAddress,
    state,
  );

  const loadTaxCategory = createTaxCategoryLoader();
  const options = (
    await Promise.all(
      shippingMethods.map((shippingMethod) =>
        getShippingOption(cart, shippingMethod, shippingAddress.country, state, loadTaxCategory),
      ),
    )
  ).filter((option) => option !== undefined);

  if (!options.length) {
    return unsupported(`No shipping method available for ${shippingAddress.country}`);
  }

  return { statusCode: 200, body: { options } };
};
