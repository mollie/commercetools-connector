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

1. Create a `payment` with `amountPlanned` = cart total and attach it to the cart. With dynamic shipping, `amountPlanned` excludes shipping. Express and the regular checkout share this payment; don't create a second one.
2. Set `custom.fields.sctm_express_session_request` on the payment (see parameters below).
3. The connector creates the session, sets `sctm_express_session_response` and clears the request field. A payment with a successful Charge or Authorization gets no new session (400); hide Express then.
4. Mount the component with the `clientAccessToken` from the response: `Mollie.Checkout(clientAccessToken).create('express-component')`.
5. When the cart changes, update `amountPlanned`, set the request field again and remount with the new token. Payments of older sessions are not booked.
6. After payment Mollie redirects to `redirectUrl` and calls the webhook, in any order. Show a pending state until the payment has a transaction with `interactionId` = Mollie payment id.
7. Create the order once the transaction is `Success`.

**Parameters of `sctm_express_session_request`**

| **Name**                | **Required** | **Note**                                                                                               |
| ----------------------- | ------------ | ------------------------------------------------------------------------------------------------------ |
| description             | √            | Mollie `description`, inherited by the payment                                                         |
| redirectUrl             | √            | Mollie `redirectUrl`                                                                                   |
| lines                   | √            | Mollie order lines, the sum must equal `amountPlanned`                                                 |
| shipping                |              | `none` (default) or `dynamic`. With `none` the shop includes shipping in `lines` (type `shipping_fee`) |
| requiredCustomerDetails |              | Subset of `email`, `billing-address`, `shipping-address`. Default: all three                           |
| locale                  |              | Mollie `locale`                                                                                        |
| metadata                |              | Added to the session metadata. `ctPaymentId`, `ctCartId` and `sessionRef` are set by the connector     |

_Example_

```json
{
  "description": "Order 10001",
  "redirectUrl": "https://shop.example.com/checkout/return",
  "shipping": "dynamic",
  "lines": [
    {
      "type": "physical",
      "description": "T-Shirt",
      "quantity": 1,
      "unitPrice": { "currency": "EUR", "value": "25.00" },
      "totalAmount": { "currency": "EUR", "value": "25.00" },
      "sku": "TS-001"
    }
  ]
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
  "callbackTokenHash": "..."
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

The first paid Mollie payment wins. An abandoned redirect checkout does not block Express; if both are paid, the later one is flagged `expressDuplicatePayment`.

The webhook

- writes email and addresses to the cart, then the shipping method in a separate update. Without a billing address (PayPal) the shipping address is used,
- sets `amountPlanned` to the paid amount and `paymentMethodInfo.method` to the wallet or Mollie method,
- adds a `Charge` transaction (`Authorization` for manual capture) with `interactionId` = Mollie payment id.

Instead of failing, the webhook records problems as interface interactions on the payment:

| **sctm_action_type**     | **Meaning**                                                                                                                                                                      |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| expressStalePayment      | An outdated session was paid. No transaction is added; refund the payment                                                                                                        |
| expressDuplicatePayment  | Another Mollie payment of this payment was paid first. Express: no transaction is added; regular checkout: the transaction is booked. Refund the payment named in `sctm_request` |
| expressAmountMismatch    | Cart total after the write back differs from the paid amount                                                                                                                     |
| expressWriteBackFailed   | The cart could not be updated. `step`: `customerData` or `shippingMethod`; without `step` the cart is missing or not active                                                      |
| expressUnreadableSession | `sctm_express_session_response` could not be parsed. No transaction is added; book or refund manually                                                                            |

**Apple Pay**

Requires Mollie's domain association file at `https://<shop domain>/.well-known/apple-developer-merchantid-domain-association` and the domain registered in the Mollie dashboard.
