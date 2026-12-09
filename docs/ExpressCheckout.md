## EXPRESS CHECKOUT

Express Components let the shopper pay with a wallet (PayPal, Google Pay, Apple Pay) directly from the cart. The connector creates a Mollie session, the shop mounts the Express component with the session's `clientAccessToken`. Email, addresses and the selected shipping method come from the wallet and are written to the cart by the connector.

> The Mollie Sessions API is in beta and must be enabled for the Mollie account.

**Integration steps**

1. Create a `payment` with `amountPlanned` = cart total and attach it to the cart. With dynamic shipping, `amountPlanned` excludes shipping.
2. Set `custom.fields.sctm_express_session_request` on the payment (see parameters below).
3. The connector creates the session and returns update actions that set `sctm_express_session_response` and clear the request field. A payment that already has a pending or successful Charge or Authorization gets no new session (400), neither does a cart with shipping mode `Multiple` (see below).
4. Read `clientAccessToken` from `sctm_express_session_response` and mount the component with Mollie.js: `Mollie.Checkout(clientAccessToken).create('express-component')`.
5. When the cart changes, update `amountPlanned` and set `sctm_express_session_request` again on the same payment. The connector creates a new session; remount the component with the new token. Payments of older sessions are not booked (see below).
6. After the wallet payment Mollie redirects the shopper to `redirectUrl` and calls the connector webhook. The redirect can arrive before the webhook, so show a pending state until the payment has a transaction with `interactionId` = Mollie payment id.
7. Create the order from the cart once the transaction is `Success`.

**Integration steps with a dedicated cart**

With `cartMode: "dedicated"` the shipping callback writes the wallet address to the cart (see Dynamic shipping), so Express runs on its own cart instead of the shopper's regular cart. The steps above change as follows:

1. Create the Express cart before mounting the component, because the component needs the session token:
   - Cart page: [replicate](https://docs.commercetools.com/api/projects/carts#replicate-cart) the regular cart (`POST /carts/replicate`). The replica gets line items, customer, discount codes and current prices, but no shipping or payment information.
   - Product page: create a new cart with the product.
2. Shorten the retention of the Express cart with `setDeleteDaysAfterLastModification`, for example to 1 day. A replica takes over the value of the regular cart, and Express carts of cancelled checkouts are never ordered.
3. Create the payment with `amountPlanned` = Express cart total without shipping and attach it to the Express cart. Set `sctm_express_session_request` with `shipping: "dynamic"` and `cartMode: "dedicated"`; `lines` come from the Express cart.
4. When the regular cart changes, create a new Express cart and a new payment, then request a new session. The old Express cart is left to its retention.
5. After the transaction is `Success`, create the order from the Express cart. For Express from the cart page, empty or delete the regular cart; from a product page, leave it untouched.
6. When the shopper cancels, nothing needs to be reset: the regular cart was not changed.

The Express cart keeps the customer of the regular cart. A storefront that loads the cart with [Get active Cart](https://docs.commercetools.com/api/projects/me-carts#get-active-cart) gets the most recently modified cart of the customer, which can be the Express cart. Keep the id of the regular cart in the storefront session instead.

**Carts with shipping mode Multiple**

The wallet returns one shipping address and one shipping option, and commercetools rejects `setShippingAddress` and `setShippingMethod` on carts with shipping mode `Multiple`. The connector therefore creates Express sessions only for carts with shipping mode `Single`. The shipping mode of a cart cannot be changed after creation, so shops that use `Multiple` run Express on a dedicated cart: create a new cart with shipping mode `Single` (the default) and the line items of the regular cart, then follow the steps above.

**Parameters of `sctm_express_session_request`**

| **Name**                | **Required** | **Note**                                                                                               |
| ----------------------- | ------------ | ------------------------------------------------------------------------------------------------------ |
| description             | √            | Mollie `description`, inherited by the payment                                                         |
| redirectUrl             | √            | Mollie `redirectUrl`                                                                                   |
| lines                   | √            | Mollie order lines, the sum must equal `amountPlanned`                                                 |
| shipping                |              | `none` (default) or `dynamic`. With `none` the shop includes shipping in `lines` (type `shipping_fee`) |
| cartMode                |              | `shared` (default) or `dedicated`, see Dynamic shipping                                                |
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

With `shipping: "dynamic"` Mollie calls `POST <connector URL>/express/shipping-options` whenever the shopper changes the address in the wallet. The connector answers with the shipping methods commercetools returns for the cart and the country (and region as `state`, if given) via [Get ShippingMethods for a Cart and Location](https://docs.commercetools.com/api/projects/shippingMethods#get-shippingmethods-for-a-cart-and-location).

`cartMode` decides whether the callback may change the cart:

- `shared` (default): the payment belongs to the shop's regular cart. The callback does not change the cart.
- `dedicated`: the payment belongs to a cart created only for this Express checkout (see Integration steps with a dedicated cart). The callback writes the wallet's partial address (country, region as `state`, city, postal code) as shipping address and uses [Get ShippingMethods for a Cart](https://docs.commercetools.com/api/projects/shippingMethods#get-shippingmethods-for-a-cart), so predicates on the shipping address apply too. If the cart cannot be updated, the callback falls back to the `shared` lookup.

In both modes:

- Shipping method predicates are evaluated against the cart. With `shared`, predicates on the shipping address see the address stored on the cart, not the wallet address, so such methods are offered only if they match the cart's current address.
- A zone location with a state matches only if the wallet region equals the state exactly (case-sensitive), for example `CO` does not match `Colorado`. Otherwise commercetools uses the zone without state for the country. The cart gets the same value as `state` after payment.
- The matching tier (`CartValue`, `CartScore`, `CartClassification`) and `freeAbove` are applied. Methods whose matching tier uses a price function are not offered.
- With tax mode `Platform`, the shipping tax is added to net rates using the method's tax category for the wallet's country and region. Methods without a tax rate for the country are not offered. With other tax modes the configured price is used.
- The option reference is `key:<shipping method key>`, or `id:<shipping method id>` without key.

The callback URL carries the commercetools payment id and a random token per session; the connector stores only the token's hash.

**After payment**

The webhook finds the commercetools payment through the session metadata and

- writes email, shipping address and billing address to the cart, then the selected shipping method in a second update, so a rejected shipping method does not block the customer data. PayPal sends only the email as billing data; the shipping address is then used as billing address,
- sets `amountPlanned` to the paid amount and `paymentMethodInfo.method` to the wallet (`googlepay`, `applepay`) or the Mollie method,
- adds a `Charge` transaction (`Authorization` for manual capture) with `interactionId` = Mollie payment id.

The connector records an interface interaction on the payment instead of failing the webhook when

| **sctm_action_type**     | **Meaning**                                                                                                                                                                                                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| expressStalePayment      | A session that is no longer the current one was paid. No transaction is added; refund the payment                                                                                                                                                                                                                         |
| expressAmountMismatch    | Cart total after the write back differs from the paid amount                                                                                                                                                                                                                                                              |
| expressWriteBackFailed   | The cart could not be updated. `step` in the response names the failed update: `customerData` (email, addresses) or `shippingMethod`, for example with external tax mode or a method that no longer matches. Without `step` the cart was not found or is no longer active. A version conflict on the cart is retried once |
| expressUnreadableSession | `sctm_express_session_response` could not be parsed. No transaction is added; check the Mollie payment and book or refund it                                                                                                                                                                                              |

**Required API client scope**

Dynamic shipping needs `view_shipping_methods` and `view_tax_categories` in addition to the scopes the connector already uses (`manage_payments`, `manage_orders`, `manage_types`, `manage_extensions`, `view_key_value_documents`, `view_project_settings`). Without `view_tax_categories` the configured shipping price is used, which is wrong for net rates.

**Apple Pay**

Apple Pay requires Mollie's domain association file at `https://<shop domain>/.well-known/apple-developer-merchantid-domain-association` and the shop domain registered in the Mollie dashboard.
