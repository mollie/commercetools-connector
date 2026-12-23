## EXPRESS CHECKOUT

Express Components let the shopper pay with a wallet (PayPal, Google Pay, Apple Pay) directly from the cart. The connector creates a Mollie session, the shop mounts the Express component with the session's `clientAccessToken`. Email, addresses and the selected shipping method come from the wallet and are written to the cart by the connector.

> Express is based on Mollie features in beta: the Sessions API is in beta, customer details (`requiredCustomerDetails`) and shipping options are in private beta. Mollie can still change them.

**Requirements**

- Mollie Sessions API, customer details and shipping options enabled for the Mollie account. Without the private beta, Mollie rejects `requiredCustomerDetails` and the shipping callback, and the session request fails.
- The payment uses the connector's payment custom type (`sctm-payment-custom-type` or `CTP_PAYMENT_CUSTOM_TYPE_KEY`). The deploy adds the fields `sctm_express_session_request` and `sctm_express_session_response`; existing installations get them with the redeploy (self-hosted: `npm run connector:post-deploy`).
- Cart with shipping mode `Single`, otherwise the session request is rejected (400).
- Prices including tax (`includedInPrice: true`) in all tax categories of the cart, including shipping methods. The session amount is fixed before the wallet returns the address, so the cart total must not change with the address.
- A tax rate for every shipping country in all tax categories of the cart, otherwise the webhook cannot write the address (`expressWriteBackFailed`, step `customerData`).
- No cart discounts on shipping costs. The shipping callback offers the price without discounts, so the shopper pays more than the cart total (`expressAmountMismatch`).

**Integration steps**

1. Create a separate `payment` for Express and attach it to the cart, next to the payments of the regular checkout. Reuse it for new sessions; it is the payment with `sctm_express_session_response`. `amountPlanned` is set by the connector.
2. Set `custom.fields.sctm_express_session_request` on the payment (see parameters below).
3. The connector creates the session with lines and amount from the cart, sets `amountPlanned`, stores `sctm_express_session_response` and clears the request field. Lines and amount leave out `mollie-surcharge-line-item` and, with dynamic shipping, the shipping costs. Once a payment of the cart has a successful Charge or Authorization, the request is rejected (400); hide Express then.
4. Mount the component with the `clientAccessToken` from the response: `Mollie.Checkout(clientAccessToken).create('express-component')`.
5. Set the request field on every mount, for example on each page load. While cart and request are unchanged, the connector returns the stored session for up to 30 minutes, so tabs and reloads share it. When the cart changes, it creates a new session; remount with the new token. Payments of older sessions are not booked.
6. After payment Mollie redirects to `redirectUrl` and calls the webhook, in any order. Show a pending state until a payment of the cart is paid (see below).
7. Create the order once a payment of the cart is paid.

**Several payments per cart**

A payment is paid when it has a `Charge` or `Authorization` in state `Success`. A cart is paid as soon as one of its payments is. The order takes all payments of the cart; the paid one counts, payments flagged `expressDuplicatePayment` are refunded.

**Parameters of `sctm_express_session_request`**

| **Name**                | **Required** | **Note**                                                                                             |
| ----------------------- | ------------ | ---------------------------------------------------------------------------------------------------- |
| description             | √            | Mollie `description`, inherited by the payment                                                       |
| redirectUrl             | √            | Mollie `redirectUrl`                                                                                 |
| shipping                |              | `none` (default) or `dynamic`. With `none` the cart's shipping costs are sent as `shipping_fee` line |
| requiredCustomerDetails |              | Subset of `email`, `billing-address`, `shipping-address`. Default: all three                         |
| locale                  |              | Mollie `locale`                                                                                      |
| metadata                |              | Added to the session metadata. `ctPaymentId`, `ctCartId` and `sessionRef` are set by the connector   |

_Example_

```json
{
  "description": "Order 10001",
  "redirectUrl": "https://shop.example.com/checkout/return",
  "shipping": "dynamic"
}
```

_Response in `sctm_express_session_response`_

```json
{
  "sessionId": "sess_...",
  "clientAccessToken": "...",
  "sessionRef": "8f0c2d3e-...",
  "amount": { "currency": "EUR", "value": "25.00" },
  "shipping": "dynamic",
  "createdAt": "2026-12-02T10:00:00+00:00",
  "callbackTokenHash": "...",
  "fingerprint": "..."
}
```

**Dynamic shipping**

With `shipping: "dynamic"` Mollie calls `POST <connector URL>/express/shipping-options` when the shopper changes the address in the wallet. The connector answers with the shipping methods for the cart and the wallet country ([Get ShippingMethods for a Cart and Location](https://docs.commercetools.com/api/projects/shippingMethods#get-shippingmethods-for-a-cart-and-location)), priced with the matching tier and `freeAbove`. The cart is not changed.

- Predicates on the shipping address use the address stored on the cart, not the wallet address.
- States are not supported: the wallet region is written to `region` only, zones and tax rates with a state never apply.
- Not offered: methods whose tier uses a price function and, with tax mode `Platform`, methods without a gross tax rate for the country.
- Without any method the callback answers 422 (`unsupported-address`).
- The option reference is `key:<key>`, or `id:<id>` without key.

Fixed shipping options (Mollie `shipping.options`, set when the session is created) are not supported. The wallet returns the address only after the session exists, so fixed options could only be computed for a default country or for all zones. With `dynamic` the options match the shopper's country; shops with one flat shipping price can use `none` and add it as `shipping_fee` line.

**After payment**

The first paid payment of the cart wins. A payment paid later is booked on its own payment and flagged `expressDuplicatePayment`; refund it with a `Refund` transaction. Two payments paid at the same moment may not be flagged.

The webhook

- writes email and addresses to the cart and removes `mollie-surcharge-line-item`, then sets the shipping method in a separate update. Google Pay sends a billing address; without one (PayPal) the shipping address is used. Skipped when another payment of the cart is already paid,
- sets `amountPlanned` to the paid amount and `paymentMethodInfo.method` to the wallet or Mollie method,
- adds a `Charge` transaction (`Authorization` for manual capture) with `interactionId` = Mollie payment id.

Instead of failing, the webhook records problems as interface interactions on the payment:

| **sctm_action_type**     | **Meaning**                                                                                                                       |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| expressStalePayment      | An outdated session was paid. No transaction is added; refund the payment                                                         |
| expressDuplicatePayment  | Another payment of the cart was paid first (`paidCtPaymentId`, `paidInteractionId`). The cart is not changed; refund this payment |
| expressAmountMismatch    | Cart total after the write back differs from the paid amount                                                                      |
| expressWriteBackFailed   | The cart could not be updated. `step`: `customerData` or `shippingMethod`; without `step` the cart is missing or not active       |
| expressUnreadableSession | `sctm_express_session_response` could not be parsed. No transaction is added; book or refund manually                             |

Merchants find these flags in the Merchant Center under the payment's interface interactions. A duplicate payment is booked, so a `Refund` transaction refunds it. A stale or unreadable payment has no transaction; refund it in the Mollie dashboard.

**Apple Pay**

Requires Mollie's domain association file at `https://<shop domain>/.well-known/apple-developer-merchantid-domain-association` and the domain registered in the Mollie dashboard.
