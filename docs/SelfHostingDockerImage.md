# Self-hosting with Docker image

This guide provides instructions for self-hosting the Mollie commercetools connector.

To get started, you need to have a Docker image for the connector.

## Docker Image

This Dockerfile is designed to create a Docker image for a Node.js application using a multi-stage build process. It separates the build environment from the runtime environment to optimize the final image size.

**File path:** [Dockerfile](https://github.com/mollie/commercetools-connector/blob/main/processor/Dockerfile)

### Prerequisites

- Docker installed on your machine.
- Basic knowledge of Docker commands.

### Building the Docker Image

To build the Docker image, navigate to the [directory](https://github.com/mollie/commercetools-connector/tree/main/processor) containing the Dockerfile and run the following command:

```bash
docker build -t your-image-name .
```

Replace `your-image-name` with a name of your choice for the Docker image.

### Running the Docker Container

After building the image, you can run the container using the following command:

```bash
docker run -e CTP_CLIENT_ID="CTP_CLIENT_ID" -e CTP_CLIENT_SECRET="CTP_CLIENT_SECRET" -p 8080:8080 your-image-name
```

Please refer to [.env.example](https://github.com/mollie/commercetools-connector/blob/main/processor/.env.example) for full list of required environment variables 

This command maps port 8080 of the container to port 8080 on your host machine.

### Accessing the Application

Once the container is running, you can access the application by navigating to `http://localhost:8080` in your web browser.

### Stopping the Container

To stop the running container, you can use the following commands:

```bash
docker ps # Find the container ID
docker stop <container_id>
```

Replace `<container_id>` with the actual ID of the running container.

### Notes

- Ensure that your application is configured to listen on the correct port (8080).
- The image is built with production dependencies only, ensuring a smaller footprint.

## Setup Scripts

The connector needs a payment API extension and custom types in your commercetools project. On commercetools Connect, the deploy hooks create and remove them. A self-hosted connector runs the same scripts itself, from the Docker image built above.

Both scripts read the environment variables listed in [.env.example](https://github.com/mollie/commercetools-connector/blob/main/processor/.env.example), the same as the running container. The examples below pass them with `--env-file`.

### Install Connector Configurations

Creates or replaces the payment API extension `sctm-payment-create-update-extension` and creates or updates the custom types for payment, transaction and interface interaction. It then points the webhook URL of open Mollie payments to `CONNECT_SERVICE_URL`, see [Updating the connector](./UpdatingTheConnector.md#webhook-url-of-existing-payments).

```bash
docker run --rm --env-file .env -e CONNECT_SERVICE_URL="https://your-connector-host/processor" your-image-name npm run connector:post-deploy
```

`CONNECT_SERVICE_URL` is the public URL that commercetools calls for the API extension. It must point to your running container and end with `/processor`.

Run the script after the first deployment and again after every connector upgrade, so new custom fields are added to the existing types.

### Uninstall Connector Configurations

Deletes the payment API extension `sctm-payment-create-update-extension`. Custom types and the data stored in them stay in your project.

```bash
docker run --rm --env-file .env -e CONNECT_SERVICE_URL="https://your-connector-host/processor" your-image-name npm run connector:pre-undeploy
```

With `CONNECT_SERVICE_URL` set, the script keeps the extension if it points to another host. Without it, the script deletes the extension whatever host it points to.

Both scripts exit with code 1 and print the reason (`Post-deploy failed: ...` or `Pre-undeploy failed: ...`) if they fail.
