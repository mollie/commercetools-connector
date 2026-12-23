# Capture Endpoint

* [Overview](#overview)
* [Token](#token)
* [Request](#request)
* [Responses](#responses)
* [Capture mode](#capture-mode)

## Overview

Captures the full amount of an authorized Mollie payment. Call it after shipping, before the authorization expires (Mollie field `captureBefore`).

The endpoint runs the same capture as [CapturePayment.md](./CapturePayment.md) and records it on the pending `Charge` transaction of the commercetools payment. Partial captures are not supported.

## Token

Send a commercetools access token of the connector's project with the scope `manage_payments:{projectKey}`, for example from the client credentials flow of the shop backend's API client.

## Request

```
POST {processorUrl}/payments/{paymentId}/capture
Authorization: Bearer {accessToken}
Content-Type: application/json

{
  "description": "Order 12345 shipped"
}
```

`{processorUrl}` is the processor URL without the `/processor` path, `{paymentId}` the ID of the commercetools payment. `description` is optional.

Keep `{processorUrl}` in the shop's configuration. A redeploy of the deployment keeps the URL, but a new installation gets a new one, for example when an update changes `connect.yaml`. Update the configuration after such an update, otherwise captures fail.

To capture an order, use the payment in `paymentInfo.payments` of the order whose `Authorization` transaction is `Success`. An order can hold more payments, for example failed attempts.

## Responses

| **Status** | **Reason** |
| --- | --- |
| 200 | Captured, also when the payment was captured before. Body: `paymentId`, `molliePaymentId`, `amount` (the captured amount, including a surcharge), `state` (`Success`) |
| 400 | The payment is not a Mollie payment |
| 401 | Token missing, invalid or expired |
| 403 | Token may not update payments of this project |
| 404 | Payment not found |
| 409 | Payment is not authorized, or Mollie does not allow the capture (for example `captureMode` is not `manual` or the authorization expired) |
| 502 | Mollie rejected the capture. The reason is also stored in `sctm_capture_errors` on the `Charge` transaction |

Error responses have a `message` and an `errors` array. A call can be repeated safely, for example after a timeout.

## Capture mode

Only payments created with manual capture can be captured. See [CreatePaymentWithSpecificParams.md](./CreatePaymentWithSpecificParams.md#capture-mode).
