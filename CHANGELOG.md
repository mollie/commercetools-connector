# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](http://keepachangelog.com/) and this project adheres to [Semantic Versioning](http://semver.org/).

## v2.2.0

Added

- Express checkout with Mollie sessions: session creation via `sctm_express_session_request`, webhook matching through session metadata, write back of customer data and shipping method to the cart
- Payment custom fields `sctm_express_session_request` and `sctm_express_session_response`, added to the payment custom type on deploy
- Dynamic shipping options endpoint `POST /express/shipping-options`, based on the shipping methods matching the cart and the wallet country
- Express sessions require a cart with shipping mode `Single`; carts with shipping mode `Multiple` are rejected with 400
- Express does not support addresses on state level: the wallet region is written to `region`, never to `state`, so zones and tax rates with a state do not apply
- Express requires prices including tax, a tax rate for every shipping country in all tax categories of the cart and no cart discounts on shipping costs
- The shipping callback offers only shipping methods whose tax rate includes tax
- Express uses its own payment on the cart; the connector builds the session lines and `amountPlanned` from the cart, without the Mollie surcharge line item
- A session request for an unchanged cart returns the stored session for up to 30 minutes, as long as no payment was made with it

Changed

- The metadata key `sessionRef` is reserved for Express sessions and removed from the metadata of regular payments
- The webhook matches payments by transaction `interactionId` first and uses the Express metadata only for payments without a match
- The webhook flags a payment that is paid after another payment of the same cart as `expressDuplicatePayment`
- A canceled payment keeps the Mollie surcharge line item when another payment of the cart has an open or paid charge with surcharge

## v2.1.0

Added

- Processor functions to create and get a session through the Mollie Checkout Sessions API. No payment flow uses them yet.

Changed

- The processor calls Mollie through `mollie-api-typescript` instead of the deprecated `@mollie/api-client`.
- `GET /application/methods` and BLIK payments use the Mollie client instead of direct API requests. A payment whose method `mollie-api-typescript` does not list yet still uses a direct API request.
- The webhook reads the refunds of a payment with a separate Mollie request, because `mollie-api-typescript` does not return embedded refunds. Each webhook call now makes two Mollie API requests instead of one.
- Mollie requests through the client time out after 8 seconds and are not retried.
- The `User-Agent` header of Mollie requests starts with the client identifier (`Speakeasy/<version> TypeScript/<node version> mollie-api-typescript/<version>`), followed by the connector version and the Mollie partner ID.
- The Mollie client checks request parameters before it sends a request. An invalid value, such as an unknown `locale`, now fails in the connector with an "unknown errors" message. Previously, the response carried the Mollie error detail.

## v2.0.0

Changed

- Reduced log output to identifiers
- Node.js 24 runtime. The processor requires Node.js 24.22.1 or newer.
- Updated dependencies, including the Merchant Center application kit 27 and React 19.
- ESLint 9 with a flat config (`processor/eslint.config.mjs`) replaces ESLint 8.
- The processor calls commercetools through `@commercetools/ts-client` and `@commercetools/platform-sdk` 9 instead of `@commercetools/sdk-client-v2`. In errors from commercetools API calls, `code` is now the commercetools error code, and a 404 error has the message `URI not found: <uri>`.
- Updated the Mollie API client to 4.6.
- The processor sends its version and the Mollie partner ID in the `User-Agent` header on every Mollie API call.
- The processor uses Node's built-in `fetch` instead of `node-fetch`.
- Direct Mollie API requests from the processor time out after 8 seconds.

Deprecated

- `CTP_SESSION_AUDIENCE` is no longer used or required. The session audience is derived from the payment API extension URL.
- `AUTHENTICATION_MODE` is deprecated and ignored. The payment API extension always requires Basic auth with the commercetools client ID and secret. Wrong credentials return HTTP 401.

Removed

- `POST /processor/install` and `POST /processor/uninstall` endpoints. Self-hosted setups run `npm run connector:post-deploy` and `npm run connector:pre-undeploy` instead. See [Self-hosting with Docker image](./docs/SelfHostingDockerImage.md#setup-scripts).
- The `preinstall` script that ran `npm-force-resolutions`. It had no effect, because `processor/package.json` defines no `resolutions`.

Fixed

- Cancelling an authorized Klarna payment returns an error when Mollie rejects the release of the authorization. Previously, the connector ignored the Mollie error.
- `GET /application/methods` returns HTTP 400 when Mollie returns an error. Previously, it returned HTTP 200 with the Mollie error body.

## v1.4.5

Added

- Support for shared payment custom type (MOL-895)

Changed

- Reduced code complexity for surcharge logic

## v1.4.4

Fixed

- Resolved dependency vulnerabilities in security audit
- Reduced code complexity to improve maintainability
- Fixed React import error in payment method details components for Commercetools platform deployment compatibility

## v1.4.3

Added

- Support Riverty and Swish payment methods

Fixed

- Failed to get the process key during custom application initialization

## v1.4.2

- Support for payment methods `in3`, `alma`, `payconiq`

## v1.4.1

Fixed

- Wrong amount returned in the connector webhook for Klarna orders

## v1.4.0

Added

- Support for payment methods `trustly` `bancomatpay` `mbway` `multibanco` `satispay` `twint` `paybybank` `eps`

## v1.3.2

Added

- A new connector setting named `CTP_TRANSACTION_CUSTOM_TYPE_KEY` for adding/updating new custom fields - the custom field key and logic would stay the same

  - IF set, new custom fields will be updated into the defined custom type key
  - IF not, new custom fields will be added into a default custom type with key `sctm_transactions_custom_type`

Updated

- Allow to cancel an Klarna authorized payment via newly introduce endpoint `/release-authorization` instead of using `DELETE` verb

## v1.3.1

Fixed

- Mollie's line item for shipping information does not include discounts.

## v1.3.0

Added

- Klarna payment method - this payment method required `captureMode` to be `manual` (refer to this file [CreatePaymentWithSpecificParams.md](./docs//CreatePaymentWithSpecificParams.md) to create payment with custom params)

## v1.2.3

Added

- Capture payment feature

Updated

- Custom type name `sctm_transaction_surcharge_cost` to `sctm_transaction_surcharge_and_capture`
- Added three more custom fields `sctm_should_capture`, `sctm_capture_description`, `sctm_capture_errors`

## v1.2.2

Fixed

- Bugs fixing for custom application unit tests

## v1.2.1

Updated

- Move setting of credit card component visibility and bank transfer payment method due date into the custom application

## v1.2.0

Added

- Mollie custom application

Updated

- [getPaymentMethods](/docs/GetPaymentMethods.md) response has new returned format as follow

  ```Typescript
  {
      id: string,
      name: Record<string, string>
      description: Record<string, string>
      image: string;
      order: number;
  }

  // e.g.
  {
    id: 'paypal',
    name: {
        'en-GB': 'PayPal',
        'de-DE': 'PayPal',
    },
    description: {
        'en-GB': '',
        'de-DE': '',
    },
    image: 'https://example.img/paypal.svg',
    order: 1
  }
  ```

## v1.1.3

Added

- New custom field for transaction: `sctm_transaction_refund_for_mollie_payment` which would store the Mollie Payment ID that need to be refunded

Fixed

[Create Refund](./docs/CreateRefund.md)

- Handling the Refund Creation for the case that the Payment has more than one Success Charge transaction

  - Changing the way to determine the Create Refund action:

    - Before

    ```Typescript
      // processor/src/utils/paymentAction.utils.ts

      if (groups.successCharge.length === 1 && groups.initialRefund.length) {
        return ConnectorActions.CreateRefund;
      }
    ```

    - After

    ```Typescript
      // processor/src/utils/paymentAction.utils.ts

      if (groups.successCharge.length >= 1 && groups.initialRefund.length) {
        return ConnectorActions.CreateRefund;
      }
    ```

  - We are supporting to create the refund for the payment which has more than one Success Charge transactions
  - By default, we will create the Refund for the latest Success Charge transaction. For example:

    ```Typescript
    // CommerceTools Payment
    {
      id: 'payment-id',
      transactions: [
        {
          type: 'Charge',
          state: 'Success',
          interactionId: 'tr_123456' // Mollie Payment ID
        },
        {
          type: 'Charge',
          state: 'Success',
          interactionId: 'tr_999999' // Mollie Payment ID
        },
        {
          type: 'Refund',
          state: 'Initial', // Creating a Refund for the Mollie Payment tr_999999
        },
      ]
    }
    ```

  - However, you can also specify the Mollie Payment ID (which stored in the `interactionId` of the Success Charge transaction) that you want to create a refund for by adding the Mollie Payment ID to the custom field `sctm_transaction_refund_for_mollie_payment` of the Initial Refund transaction. For example:

    ```Typescript
    // CommerceTools Payment
    {
      id: 'payment-id',
      transactions: [
        {
          type: 'Charge',
          state: 'Success',
          interactionId: 'tr_123456' // Mollie Payment ID
        },
        {
          type: 'Charge',
          state: 'Success',
          interactionId: 'tr_999999' // Mollie Payment ID
        },
        {
          type: 'Refund',
          state: 'Initial',
          custom: {
            type: {
              ...
            },
            fields: {
              sctm_transaction_refund_for_mollie_payment: 'tr_123456' // Creating a Refund for the Mollie Payment tr_123456
            }
          }
        },
      ]
    }
    ```

[Cancel Refund](./docs/CancelPaymentRefund.md)

- Following the changes for creating refund, we also updated the handler for Refund Cancellation to match with the above changes

  - Changing the way to determine the Cancel Refund action:

    - Before

    ```Typescript
      // processor/src/utils/paymentAction.utils.ts

      if (
        groups.successCharge.length === 1 &&
        groups.pendingRefund.length === 1 &&
        groups.initialCancelAuthorization.length === 1
      ) {
        return ConnectorActions.CancelRefund;
      }
    ```

    - After

    ```Typescript
      // processor/src/utils/paymentAction.utils.ts

      if (
        groups.successCharge.length >= 1 &&
        groups.pendingRefund.length >= 1 &&
        groups.initialCancelAuthorization.length === 1
      ) {
        return ConnectorActions.CancelRefund;
      }
    ```

  - To support the old versions, we will create the cancellation for the latest Pending Refund transaction (which is a pending refund for the latest Success Charge transaction in that payment). For example:

    ```Typescript
    // CommerceTools Payment
    {
      id: 'payment-id',
      transactions: [
        {
          type: 'Charge',
          state: 'Success',
          interactionId: 'tr_123456' // Mollie Payment ID
        },
        {
          type: 'Charge',
          state: 'Success',
          interactionId: 'tr_999999' // Mollie Payment ID
        },
        {
          id: 'refund-transaction-1',
          type: 'Refund',
          state: 'Pending',
          interactionId: 're_123456', // Mollie Refund ID
        },
        {
          id: 'refund-transaction-2',
          type: 'Refund',
          state: 'Pending',
          interactionId: 're_999999', // Mollie Refund ID
        },
        {
          type: 'CancelAuthorization',
          state: 'Initial'
          // interactionId is not set
        }
      ]
    }

    // In this case, this will be considered as a Cancellation request for the Pending Refund with id: refund-transaction-2
    ```

    **_Note:_ The above solution is just for supporting the old versions and will be remove in the near future (in next versions). From this version, please follow the below solution.**

  - However, to do it in a correct way, from this version, you should specify the Mollie Refund ID (which stored in the `interactionId` of the Pending Refund transaction) that you want to cancel by putting it in the `interactionId` of the Initial CancelAuthorization. For example:

    ```Typescript
    // CommerceTools Payment
    {
      id: 'payment-id',
      transactions: [
        {
          type: 'Charge',
          state: 'Success',
          interactionId: 'tr_123456' // Mollie Payment ID
        },
        {
          type: 'Charge',
          state: 'Success',
          interactionId: 'tr_999999' // Mollie Payment ID
        },
        {
          id: 'refund-transaction-1',
          type: 'Refund',
          state: 'Pending',
          interactionId: 're_123456', // Mollie Refund ID
        },
        {
          id: 'refund-transaction-2',
          type: 'Refund',
          state: 'Pending',
          interactionId: 're_999999', // Mollie Refund ID
        },
        {
          type: 'CancelAuthorization',
          state: 'Initial',
          interactionId: 're_123456' // Mollie Refund ID that you want to cancel
        }
      ]
    }

    // In this case, this will be considered as a Cancellation request for the Pending Refund with id: refund-transaction-1
    ```

## v1.1.2

Added

- Add configuration to enable authorization mode
- OAuth middleware for securing connector endpoint

## v1.1.1

Fixed

- Type converting issue in payment method listing endpoint

## v1.1.0

Added

- DockerImage for self hosting on AWS
- Installation endpoint for required configurations

## v1.0.4

Added

- Add configuration to enable authorization mode
- OAuth middleware for securing connector endpoint

## v1.0.3

Added

- Add docs for status checking endpoint
- Endpoints for checking connector statuses

## v1.0.2

Fixed

- Fix the issue that the payment method is not correctly set in some cases

## v1.0.1

Added

- Changelog

Updated

- Postman collection
- Interface interaction field naming to differentiate the connector itself to others

## v1.0.0

Added

- General configurations for Commercetools, Mollie and connector related
- Package version for requests
- Log mechanism
- Supporting payment methods namely:
  - [Apple pay](https://docs.mollie.com/docs/apple-pay)
  - [Bancontact](https://docs.mollie.com/docs/bancontact)
  - [BLIK](https://docs.mollie.com/docs/blik)
  - [Credit/debit card](https://docs.mollie.com/docs/cards)
  - [Gift cards](https://docs.mollie.com/docs/giftcards)
  - [iDEAL](https://docs.mollie.com/docs/ideal)
  - [KBC/CBC](https://docs.mollie.com/docs/kbc)
  - [Paypal](https://docs.mollie.com/docs/paypal)
  - [Przelewy24](https://docs.mollie.com/docs/przelewy24)
- Supporting for [Apply pay direct](https://docs.mollie.com/docs/direct-integration-of-apple-pay) & [Mollie card component](https://docs.mollie.com/docs/mollie-components)
- Filter options for listing payment methods
- Create/cancel payment via Payment API
- Refund/cancel refund payment via Refund API
- Webhooks for payment status update, cancel payment, refund payment
- Unit tests via Jest
- Possibility to manage the due date period for bank transfering
- Postman collection for developers
