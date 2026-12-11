# Authorization Guide for Mollie Integration

## Introduction

This guide explains how to connect to the Mollie client and verify the connection. The initial connection setup will be used across various features requiring Mollie integration.

## Securing connector endpoints

To call our connector endpoint esp. the processor endpoint (/processor/*), Basic Authentication using commercetools client credentials is required. This authentication is configured in the extension destination.

``` MD
CREATE/UPDATE Extension 
{
    ...
    "destination": {
        "type": "HTTP",
        "url": "https://your-connector-url.com/processor",
        "authentication": {
            "type": "AuthorizationHeader",
            "headerValue": "Basic <base64-encoded-clientId:clientSecret>"
        }
    }
    ...
}

```

The connector uses Basic Authentication with your commercetools client ID and client secret. These credentials are automatically used when creating extensions during deployment.

## Connecting to Mollie

To connect to the Mollie account, you must specify the `MOLLIE_API_TEST_KEY` and `MOLLIE_API_LIVE_KEY` in your .env file. You can get the API key from your Mollie Dashboard.

## Verify Connection

To verify that the connection to the Mollie account is successful, call `GET /processor/mollie/status` with the same `Authorization` header that the payment API extension sends (see [Securing connector endpoints](#securing-connector-endpoints)). Requests without valid credentials return HTTP 401.

If the connector cannot reach the Mollie API, the endpoint returns HTTP 502 with `{ "error": "Mollie API request failed" }`. The processor log holds the details.

The expected response is a JSON object holding the current Mollie profile information including `mode`, `name`, `website`, and `status`.

Example response:

```json
{
  "mode": "test",
  "name": "Mollie B.V.",
  "website": "https://www.mollie.com",
  "status": "verified"
}
