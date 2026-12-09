## EXPRESS CHECKOUT

Express Components let the shopper pay with a wallet (PayPal, Google Pay, Apple Pay) directly from the cart. The connector creates a Mollie session, the shop mounts the Express component with the session's `clientAccessToken`. Email, addresses and the selected shipping method come from the wallet and are written to the cart by the connector.

> The Mollie Sessions API is in beta and must be enabled for the Mollie account.

**Integration steps**

1. Create a `payment` with `amountPlanned` = cart total and attach it to the cart. With dynamic shipping, `amountPlanned` excludes shipping.
2. Set `custom.fields.sctm_express_session_request` on the payment (see parameters below).
3. The connector creates the session and returns update actions that set `sctm_express_session_response` and clear the request field. A payment that already has a pending or successful Charge or Authorization gets no new session (400).
4. Read `clientAccessToken` from `sctm_express_session_response` and mount the component with Mollie.js: `Mollie.Checkout(clientAccessToken).create('express-component')`.
5. When the cart changes, update `amountPlanned` and set `sctm_express_session_request` again on the same payment. The connector creates a new session; remount the component with the new token. Payments of older sessions are not booked (see below).
6. After the wallet payment Mollie redirects the shopper to `redirectUrl` and calls the connector webhook. The redirect can arrive before the webhook, so show a pending state until the payment has a transaction with `interactionId` = Mollie payment id.
7. Create the order from the cart once the transaction is `Success`.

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

With `shipping: "dynamic"` Mollie calls `POST <connector URL>/express/shipping-options` whenever the shopper changes the address in the wallet. The connector answers with the shipping methods commercetools returns for the cart and the country (and region as `state`, if given) via [Get ShippingMethods for a Cart and Location](https://docs.commercetools.com/api/projects/shippingMethods#get-shippingmethods-for-a-cart-and-location). The cart is not changed:

- Shipping method predicates are evaluated against the cart. Predicates on the shipping address see the address stored on the cart, not the wallet address, so such methods are offered only if they match the cart's current address.
- A zone location with a state matches only if the wallet region equals the state exactly (case-sensitive), for example `CO` does not match `Colorado`. Otherwise commercetools uses the zone without state for the country. The cart gets the same value as `state` after payment.
- The matching tier (`CartValue`, `CartScore`, `CartClassification`) and `freeAbove` are applied. Methods whose matching tier uses a price function are not offered.
- With tax mode `Platform`, the shipping tax is added to net rates using the method's tax category for the wallet's country and region. Methods without a tax rate for the country are not offered. With other tax modes the configured price is used.
- The option reference is `key:<shipping method key>`, or `id:<shipping method id>` without key.

The callback URL carries the commercetools payment id and a random token per session; the connector stores only the token's hash. The callback does not change the cart.

**After payment**

The webhook finds the commercetools payment through the session metadata and

- writes email, shipping address and billing address to the cart, then the selected shipping method in a second update, so a rejected shipping method does not block the customer data. PayPal sends only the email as billing data; the shipping address is then used as billing address,
- sets `amountPlanned` to the paid amount and `paymentMethodInfo.method` to the wallet (`googlepay`, `applepay`) or the Mollie method,
- adds a `Charge` transaction (`Authorization` for manual capture) with `interactionId` = Mollie payment id.

The connector records an interface interaction on the payment instead of failing the webhook when

| **sctm_action_type**     | **Meaning**                                                                                                                                                                                                                                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| expressStalePayment      | A session that is no longer the current one was paid. No transaction is added; refund the payment                                                                                                                                                                                                                                                 |
| expressAmountMismatch    | Cart total after the write back differs from the paid amount                                                                                                                                                                                                                                                                                      |
| expressWriteBackFailed   | The cart could not be updated. `step` in the response names the failed update: `customerData` (email, addresses) or `shippingMethod`, for example with multiple shipping mode, external tax mode or a method that no longer matches. Without `step` the cart was not found or is no longer active. A version conflict on the cart is retried once |
| expressUnreadableSession | `sctm_express_session_response` could not be parsed. No transaction is added; check the Mollie payment and book or refund it                                                                                                                                                                                                                      |

**Required API client scope**

Dynamic shipping needs `view_shipping_methods` and `view_tax_categories` in addition to the scopes the connector already uses (`manage_payments`, `manage_orders`, `manage_types`, `manage_extensions`, `view_key_value_documents`, `view_project_settings`). Without `view_tax_categories` the configured shipping price is used, which is wrong for net rates.

**Apple Pay**

Apple Pay requires Mollie's domain association file at `https://<shop domain>/.well-known/apple-developer-merchantid-domain-association` and the shop domain registered in the Mollie dashboard.
