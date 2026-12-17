# Authorization Guide for Mollie Integration

## Introduction

This guide explains how to connect to the Mollie client and verify the connection. The initial connection setup will be used across various features requiring Mollie integration.

## Securing connector endpoints

The processor endpoint `POST /processor` requires a Basic Authorization header. The payment API extension sends it, and the post-deploy script configures it in the extension destination.

``` MD
CREATE/UPDATE Extension 
{
    ...
    "destination": {
        "type": "HTTP",
        "url": "https://your-connector-url.com/processor",
        "authentication": {
            "type": "AuthorizationHeader",
            "headerValue": "Basic <base64-encoded-clientId:callbackSecret>"
        }
    }
    ...
}

```

`clientId` is your commercetools client ID (`CTP_CLIENT_ID`). `callbackSecret` is derived from your commercetools client secret (`CTP_CLIENT_SECRET`) as a hex-encoded HMAC-SHA256 of the fixed string `sctm-extension-callback`. Calls with any other header return HTTP 401.

On commercetools Connect, the deploy hook sets the header. A self-hosted connector sets it by running `npm run connector:post-deploy` (see [Self-hosting with Docker image](./SelfHostingDockerImage.md#setup-scripts)). Run the script again after every rotation of the client secret. The processor derives the expected value from the current `CTP_CLIENT_SECRET`, so the old header stops working.

### Rate limit on failed authorization

`POST /processor`, `GET /processor/mollie/status` and `GET /application/methods` count HTTP 401 responses per client IP address. After 20 of them within a 15-minute window, every further request from that address returns HTTP 429 with `{ "error": "Too many failed authorization attempts" }` until the window ends. Requests that carry the valid extension authorization header are never limited, so the payment API extension keeps working.

Each processor instance keeps its own counter in memory, and a restart resets it. The processor takes the client IP address from the direct connection and ignores `X-Forwarded-For`. Behind a load balancer or reverse proxy, all clients share the proxy's address, so failed attempts from any client can also block the Merchant Center application's requests to `GET /application/methods` for up to 15 minutes.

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
