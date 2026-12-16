import { Cart, Payment } from '@commercetools/platform-sdk';
import { getCartFromPayment, updateCart } from '../commercetools/cart.commercetools';
import { createCartUpdateActions } from '../utils/map.utils';
import { CTTransactionState, CTTransactionType } from '../types/commercetools.types';
import { CustomFields } from '../utils/constant.utils';

const hasOtherActiveSurcharge = (cart: Cart, ctPaymentId: string): boolean =>
  (cart.paymentInfo?.payments ?? []).some(
    (reference) =>
      reference.id !== ctPaymentId &&
      (reference.obj?.transactions ?? []).some(
        (transaction) =>
          (transaction.type === CTTransactionType.Charge || transaction.type === CTTransactionType.Authorization) &&
          (transaction.state === CTTransactionState.Pending || transaction.state === CTTransactionState.Success) &&
          transaction.custom?.fields?.[CustomFields.transactions.fields.surchargeCost.name] !== undefined,
      ),
  );

export const removeCartMollieCustomLineItem = async (ctPayment: Payment): Promise<Cart> => {
  const cart = await getCartFromPayment(ctPayment.id, { expandPayments: true });

  if (hasOtherActiveSurcharge(cart, ctPayment.id)) {
    return cart;
  }

  // Right here we just remove the custom line item, so set 0 as surcharge amount to by pass the condition inside createCartUpdateActions()
  const removeCustomLineItemAction = createCartUpdateActions(cart, ctPayment, 0);

  return await updateCart(cart, removeCustomLineItemAction);
};
