# Payment Links

* [Overview](#overview)
* [Custom fields](#custom-fields)
* [Settings](#settings)
* [Paying the link](#paying-the-link)
* [Re-creating an expired link](#re-creating-an-expired-link)
* [Known limitations](#known-limitations)

## Overview

When a Mollie payment fails, the processor creates a single-use Mollie payment link and stores it on the commercetools payment. The shop can send the link to the customer, who pays the order without a new checkout.

The processor calls Mollie's [create payment link](https://docs.mollie.com/reference/create-payment-link) endpoint.

The processor creates the link when the Mollie webhook reports the status `failed` for a payment. Payments with the status `canceled` or `expired` get no link. Refunded payments get none either: a refund leaves the Mollie payment `paid`, and the webhook only updates the refund transactions. A commercetools payment gets one link at most: if a link ID is already stored, the processor creates no second one.

The link takes its data from the failed Mollie payment. Where that payment has no product lines or no address, the processor takes them from the cart of the commercetools payment:

| **Link parameter** | **Value** |
| --- | --- |
| `amount` | `amountPlanned` of the commercetools payment, without the Mollie surcharge |
| `description` | Description of the failed payment |
| `lines` | Lines of the failed payment, without the surcharge line. If the failed payment has no product lines, the processor builds them from the cart: line items, custom line items except the surcharge line, shipping and a discount on the cart total, with gross amounts and the cart's tax rates. If these lines do not add up to `amountPlanned`, the processor sends no lines and logs a warning |
| `billingAddress`, `shippingAddress` | Addresses of the failed payment, otherwise those of the cart. The billing address falls back to the cart's customer email |
| `reusable` | `false` |
| `expiresAt` | Failure time of the Mollie payment (`failedAt`) plus the validity from the [settings](#settings). A retried webhook sends the same value, so Mollie accepts the request under the same idempotency key. A re-created link uses its creation time instead |
| `redirectUrl` | Redirect URL from the [settings](#settings). Not sent when empty, so Mollie shows its standard page |
| `webhookUrl` | `<processor origin>/webhook?ctPaymentId=<commercetools payment ID>` |

The processor writes the link fields in the same update as the `Failure` state of the charge transaction. After that update, it removes the Mollie surcharge line (`mollie-surcharge-line-item`) from the cart. If the cart update fails, the processor logs a warning and keeps the payment update.

If Mollie rejects the link, the processor stores the reason in `sctm_payment_link_error`, for example `Payment link could not be created: The amount is invalid (field: amount)`.

Without lines, Mollie does not offer Klarna on the link. If the cart cannot be read, the processor logs a warning and creates the link from the data of the failed payment.

## Custom fields

The fields belong to the payment custom type. The post-deploy script adds them to an existing type. The Merchant Center shows them in the custom fields of the payment, under the labels below. `sctm_payment_link_error` is a multi-line text field.

| **Custom field** | **Type** | **Merchant Center label (en)** | **Description** |
| --- | --- | --- | --- |
| `sctm_payment_link_id` | String | Mollie payment link ID | ID of the Mollie payment link (`pl_...`) |
| `sctm_payment_link_url` | String | Mollie payment link URL | URL the customer opens to pay |
| `sctm_payment_link_expires_at` | DateTime | Mollie payment link expiry date | Expiry date of the link |
| `sctm_payment_link_error` | String | Mollie payment link error | Reason why a link was not created or re-created. Cleared when a link is created |
| `sctm_payment_link_recreate` | Boolean | Re-create expired Mollie payment link | Set to `true` to re-create an expired link. The processor sets it back to `false` |

## Settings

The Merchant Center application shows the payment link settings on its start page. Users with the Manage permission can change them.

| **Setting** | **Default** | **Rule** |
| --- | --- | --- |
| Link validity in days | 30 | Whole number, at least 1 |
| Redirect URL after payment | empty | Optional. Must be an `https` URL |

The application stores the settings in the custom object with container `sctm-app-settings` and key `payment-link`. The processor reads them each time it creates a link, so a change applies to the next link. Without the custom object, the processor uses the defaults. If commercetools returns any other error while reading the settings, the processor answers the webhook with an error, so Mollie retries it.

## Paying the link

Mollie calls the webhook with the payment link ID and the `ctPaymentId` query parameter. The processor:

1. Finds the commercetools payment by `sctm_payment_link_id`.
2. Checks that its ID equals `ctPaymentId`. Otherwise it ignores the call.
3. Reads the payments of the link from Mollie.
4. Adds a transaction of type `Charge` with state `Success` for each paid link payment. The `interactionId` is the Mollie payment ID (`tr_...`), the amount is the paid amount.

The processor sends no capture mode with the link, so Mollie captures link payments immediately. The manual capture from [Capture payment](./CapturePayment.md) does not apply to them.

A repeated webhook adds no second transaction, because the processor skips link payments whose ID is already an `interactionId` on the payment. Failed attempts on the link page are only logged.

## Re-creating an expired link

To give the customer a new link, set `sctm_payment_link_recreate` to `true`. The processor re-creates the link only when all of these conditions hold. Otherwise it stores the reason in `sctm_payment_link_error`:

| **Condition** | **Error if not met** |
| --- | --- |
| A link ID is stored | `No payment link exists for this payment.` |
| The payment has no `Charge` transaction with state `Success` | `The payment is already paid.` |
| `sctm_payment_link_expires_at` is set | `The payment link has no expiry date. Set the expiry date to a past date to re-create the link.` |
| `sctm_payment_link_expires_at` is in the past | `The payment link is still active.` |

If the old link can still be paid in Mollie, because it is not archived and its Mollie expiry date has not passed, the processor archives it first. If Mollie rejects the archiving, the processor stores `The old payment link could not be archived: <reason>` and creates no new link.

The new link copies amount, description, lines and addresses of the expired link. Expiry date and redirect URL come from the current [settings](#settings). On success, the processor overwrites the stored ID, URL and expiry date. In every case it sets `sctm_payment_link_recreate` back to `false`. If Mollie cannot return the old link, the processor rejects the commercetools update with an error.

To replace a link that has not expired yet, set its expiry date to a past date in the same update:

```json
ENDPOINT: `https://api.europe-west1.gcp.commercetools.com/{{your_project_key}}/payments/{{payment_id}}`
{
    "version": {{payment_version}},
    "actions": [
        {
            "action": "setCustomField",
            "name": "sctm_payment_link_expires_at",
            "value": "2026-01-01T00:00:00.000Z"
        },
        {
            "action": "setCustomField",
            "name": "sctm_payment_link_recreate",
            "value": true
        }
    ]
}
```

## Known limitations

- Links are single-use (`reusable: false`). A link cannot be paid a second time.
- The processor creates a link only for a failed payment. It cannot create one for another payment, for example a cancelled or refunded one. Re-creating works only where a link already exists.
- Cancelling the commercetools payment does not archive its link in Mollie. The link stays payable until it expires.

If the shop starts a new checkout attempt on the same commercetools payment and the customer also pays the link, the customer pays twice. The connector does not block either path. Refund one of the two charges in that case.
