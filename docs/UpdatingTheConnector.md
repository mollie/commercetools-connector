# Updating the connector

* [Redeploy or new installation](#redeploy-or-new-installation)
* [Webhook URL of existing payments](#webhook-url-of-existing-payments)
* [Update with a new installation](#update-with-a-new-installation)
* [Self-hosted connector](#self-hosted-connector)

## Redeploy or new installation

On commercetools Connect, an update runs either as a redeploy of the existing deployment or as a new installation.

A redeploy keeps the deployment and its URL. Use it whenever commercetools Connect allows it.

A new installation creates a deployment with a new URL. It is needed when the redeploy is rejected, for example because the applications in `connect.yaml` changed between the installed and the new version. The [CHANGELOG](../CHANGELOG.md) states when a version needs a new installation.

## Webhook URL of existing payments

Mollie calls the webhook URL that the connector set when it created the payment: `<deployment URL>/webhook`. Mollie calls it for status changes of the payment, and for refunds and chargebacks on it. After a new installation, payments created before the update still point to the old deployment.

The connector moves these payments to the new deployment:

- **Open payments**: the post-deploy script of the new deployment sets the webhook URL of every Mollie payment whose commercetools payment was created in the last 100 days and has a transaction in state `Initial` or `Pending`. This covers open and pending payments, authorized payments waiting for capture, and pending refunds. For a payment whose status changed while its webhook went to the old deployment, the script then reads the current status from Mollie and updates the commercetools payment, as the webhook would have done. Older payments are final at Mollie and stay unchanged.
- **Paid and older payments**: before the connector creates a refund, captures or cancels a payment, it sets the payment's webhook URL to the current deployment if it points elsewhere.

The script does not update a commercetools payment that has a transaction in state `Initial`, such as a refund that was never processed. The update would run the payment API extension, which would then execute that request. The script logs these payments with `Skipped status sync because of an Initial transaction`; check them and remove or complete the open request.

The post-deploy log shows the result as `SCTM - migrateWebhookUrls - scanned: <n>, updated: <n>, resynced: <n>, failed: <n>`. Payments that failed are logged with their Mollie and commercetools payment IDs. A failed migration does not fail the deployment. To retry, redeploy the new deployment, which runs the post-deploy script again.

The script only sees Mollie payments of the mode the connector runs in (`CONNECTOR_MODE`). Payments created in the other mode are logged as failed.

## Update with a new installation

1. Install the new version as a new deployment while the old deployment is still running. Its post-deploy script points the payment API extension to the new deployment and migrates the webhook URLs.
2. Check the post-deploy log for failed payments.
3. Update every configuration outside the connector that holds the old deployment URL.
4. Undeploy the old deployment. Its pre-undeploy script keeps the payment API extension, because the extension now belongs to the new deployment.

If the old deployment is undeployed first, checkout fails until the new deployment is installed, because there is no payment API extension in between. Webhooks Mollie sends in that time are lost. The post-deploy script of the new deployment picks up the status changes of open payments, but avoid the gap.

## Self-hosted connector

A self-hosted connector runs the same scripts, see [Setup scripts](./SelfHostingDockerImage.md#setup-scripts). If the public URL of the connector changes, run `connector:post-deploy` with the new `CONNECT_SERVICE_URL`. Run `connector:pre-undeploy` for the old host only with its own `CONNECT_SERVICE_URL`. Without it, the script removes the payment API extension whatever deployment it points to.
