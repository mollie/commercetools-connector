import { Cart, Payment, PaymentUpdateAction, UpdateAction } from '@commercetools/platform-sdk';
import { PaymentLinkResponse, PaymentResponseStatus } from 'mollie-api-typescript/models';
import {
  archiveMolliePaymentLink,
  createMolliePaymentLink,
  getMolliePaymentLink,
  listMolliePaymentLinkPayments,
} from '../mollie/paymentLink.mollie';
import { getPaymentByPaymentLinkId, updatePayment } from '../commercetools/payment.commercetools';
import { getPaymentExtensionUrl } from '../commercetools/extensions.commercetools';
import { getPaymentLinkSettings } from '../commercetools/customObjects.commercetools';
import { getCartFromPayment } from '../commercetools/cart.commercetools';
import { setCustomFields } from '../commercetools/action.commercetools';
import {
  createMollieAddressFromCart,
  createMollieLinesFromCart,
  createMolliePaymentLinkParams,
  removeSurchargeFromLinkSource,
} from '../utils/map.utils';
import { makeCTMoney, makeMollieAmount } from '../utils/mollie.utils';
import { CustomFields, MOLLIE_SHIPPING_LINE_DESCRIPTION } from '../utils/constant.utils';
import { logger } from '../utils/logger.utils';
import { toErrorLog } from '../utils/error.utils';
import CustomError from '../errors/custom.error';
import { ControllerResponseType } from '../types/controller.types';
import { MolliePayment, PaymentLinkSource } from '../types/mollie.types';
import { CTTransactionState, CTTransactionType } from '../types/commercetools.types';

const LINK_ERROR_PREFIX = 'Payment link could not be created: ';
const ARCHIVE_ERROR_PREFIX = 'The old payment link could not be archived: ';

const describeError = (error: unknown): string => (error instanceof CustomError ? error.message : 'unknown error');

const hasStoredPaymentLink = (ctPayment: Payment): boolean =>
  Boolean(ctPayment.custom?.fields?.[CustomFields.paymentLink.id]);

const hasSuccessfulCharge = (ctPayment: Payment): boolean =>
  ctPayment.transactions.some(
    (transaction) => transaction.type === CTTransactionType.Charge && transaction.state === CTTransactionState.Success,
  );

const linkErrorAction = (message: string): UpdateAction => setCustomFields(CustomFields.paymentLink.error, message);

const clearLinkErrorActions = (ctPayment: Payment): UpdateAction[] =>
  ctPayment.custom?.fields?.[CustomFields.paymentLink.error] ? [setCustomFields(CustomFields.paymentLink.error)] : [];

const createLinkActions = async (
  ctPayment: Payment,
  idempotencySource: string,
  source: PaymentLinkSource,
  validFrom?: string,
): Promise<UpdateAction[]> => {
  const params = createMolliePaymentLinkParams({
    ctPaymentId: ctPayment.id,
    idempotencySource,
    source,
    validFrom,
    extensionUrl: await getPaymentExtensionUrl(),
    settings: await getPaymentLinkSettings(),
  });

  try {
    const link = await createMolliePaymentLink(params);

    return [
      setCustomFields(CustomFields.paymentLink.id, link.id),
      setCustomFields(CustomFields.paymentLink.url, link.links.paymentLink.href),
      setCustomFields(CustomFields.paymentLink.expiresAt, link.expiresAt ?? undefined),
      ...clearLinkErrorActions(ctPayment),
    ];
  } catch (error: unknown) {
    return [linkErrorAction(LINK_ERROR_PREFIX + describeError(error))];
  }
};

const hasProductLines = (lines?: unknown[] | null): boolean =>
  Boolean(lines?.some((line) => (line as { description?: string }).description !== MOLLIE_SHIPPING_LINE_DESCRIPTION));

const readCart = async (ctPaymentId: string): Promise<Cart | undefined> => {
  try {
    return await getCartFromPayment(ctPaymentId);
  } catch (error: unknown) {
    logger.warn(`SCTM - createFailedPaymentLinkActions - cart not readable, payment ${ctPaymentId}`, toErrorLog(error));
    return undefined;
  }
};

const createLinesFromCart = (cart: Cart, ctPayment: Payment): object[] | undefined => {
  const lines = createMollieLinesFromCart(cart, ctPayment.amountPlanned);

  if (!lines) {
    logger.warn(`SCTM - createFailedPaymentLinkActions - cart lines do not match the amount, payment ${ctPayment.id}`);
  }

  return lines;
};

const completeSourceFromCart = async (ctPayment: Payment, source: PaymentLinkSource): Promise<PaymentLinkSource> => {
  const productLines = hasProductLines(source.lines) ? source.lines : undefined;

  if (productLines && source.billingAddress && source.shippingAddress) {
    return source;
  }

  const cart = await readCart(ctPayment.id);

  return {
    ...source,
    lines: productLines ?? (cart && createLinesFromCart(cart, ctPayment)),
    billingAddress:
      source.billingAddress ?? (cart && createMollieAddressFromCart(cart.billingAddress, cart.customerEmail)),
    shippingAddress: source.shippingAddress ?? (cart && createMollieAddressFromCart(cart.shippingAddress)),
  };
};

export const createFailedPaymentLinkActions = async (
  ctPayment: Payment,
  molliePayment: MolliePayment,
): Promise<UpdateAction[]> => {
  if (hasStoredPaymentLink(ctPayment)) {
    return [];
  }

  const source = removeSurchargeFromLinkSource(
    {
      amount: molliePayment.amount,
      description: molliePayment.description,
      lines: molliePayment.lines,
      billingAddress: molliePayment.billingAddress,
      shippingAddress: molliePayment.shippingAddress,
    },
    ctPayment.amountPlanned,
  );

  return createLinkActions(
    ctPayment,
    molliePayment.id,
    await completeSourceFromCart(ctPayment, source),
    molliePayment.failedAt ?? undefined,
  );
};

export const handlePaymentLinkWebhook = async (paymentLinkId: string, ctPaymentId?: string): Promise<void> => {
  const ctPayment = await getPaymentByPaymentLinkId(paymentLinkId);

  if (!ctPayment) {
    logger.warn(`SCTM - handlePaymentLinkWebhook - unknown payment link ${paymentLinkId}`);
    return;
  }

  if (ctPayment.id !== ctPaymentId) {
    logger.warn(
      `SCTM - handlePaymentLinkWebhook - ctPaymentId mismatch for payment link ${paymentLinkId}, payment ${ctPayment.id}`,
    );
    return;
  }

  const knownInteractionIds = new Set(ctPayment.transactions.map((transaction) => transaction.interactionId));
  const actions: PaymentUpdateAction[] = [];

  for (const linkPayment of await listMolliePaymentLinkPayments(paymentLinkId)) {
    if (linkPayment.status !== PaymentResponseStatus.Paid) {
      logger.info(
        `SCTM - handlePaymentLinkWebhook - link ${paymentLinkId} payment ${linkPayment.id} status ${linkPayment.status}`,
      );
      continue;
    }

    if (!knownInteractionIds.has(linkPayment.id)) {
      actions.push({
        action: 'addTransaction',
        transaction: {
          type: CTTransactionType.Charge,
          state: CTTransactionState.Success,
          interactionId: linkPayment.id,
          amount: makeCTMoney(linkPayment.amount),
        },
      });
    }
  }

  if (actions.length) {
    await updatePayment(ctPayment, actions);
  }
};

const getRecreateRefusal = (ctPayment: Payment, storedLinkId?: string): string | undefined => {
  const fields = ctPayment.custom?.fields ?? {};

  if (!storedLinkId) {
    return 'No payment link exists for this payment.';
  }

  if (hasSuccessfulCharge(ctPayment)) {
    return 'The payment is already paid.';
  }

  const expiresAt = fields[CustomFields.paymentLink.expiresAt];
  if (!expiresAt) {
    return 'The payment link has no expiry date. Set the expiry date to a past date to re-create the link.';
  }

  if (new Date(expiresAt).getTime() > Date.now()) {
    return 'The payment link is still active.';
  }

  return undefined;
};

const isPayableInMollie = (link: PaymentLinkResponse): boolean =>
  !link.archived && (!link.expiresAt || new Date(link.expiresAt).getTime() > Date.now());

export const handleRecreatePaymentLink = async (ctPayment: Payment): Promise<ControllerResponseType> => {
  const resetAction = setCustomFields(CustomFields.paymentLink.recreate, false);
  const storedLinkId = ctPayment.custom?.fields?.[CustomFields.paymentLink.id];
  const refusal = getRecreateRefusal(ctPayment, storedLinkId);

  if (refusal) {
    return { statusCode: 200, actions: [resetAction, linkErrorAction(refusal)] };
  }

  const expiredLink = await getMolliePaymentLink(storedLinkId);

  if (isPayableInMollie(expiredLink)) {
    try {
      await archiveMolliePaymentLink(storedLinkId);
    } catch (error: unknown) {
      return { statusCode: 200, actions: [resetAction, linkErrorAction(ARCHIVE_ERROR_PREFIX + describeError(error))] };
    }
  }

  const linkActions = await createLinkActions(ctPayment, storedLinkId, {
    amount: expiredLink.amount ?? makeMollieAmount(ctPayment.amountPlanned),
    description: expiredLink.description,
    lines: expiredLink.lines,
    billingAddress: expiredLink.billingAddress,
    shippingAddress: expiredLink.shippingAddress,
  });

  return { statusCode: 200, actions: [resetAction, ...linkActions] };
};
