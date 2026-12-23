import { ClientBuilder } from '@commercetools/ts-client';
import { authMiddlewareOptions } from '../middleware/auth.middleware';
import { httpMiddlewareOptions } from '../middleware/http.middleware';
import { userAgentMiddlewareOptions } from '../middleware/userAgent.middleware';
import { readConfiguration } from '../utils/config.utils';

/**
 * Create a new client builder.
 * This code creates a new Client that can be used to make API calls
 */
export const createClient = () =>
  new ClientBuilder()
    .withProjectKey(readConfiguration().commerceTools.projectKey)
    .withClientCredentialsFlow(authMiddlewareOptions)
    .withHttpMiddleware(httpMiddlewareOptions)
    .withUserAgentMiddleware(userAgentMiddlewareOptions)
    .build();

/**
 * Create a client that uses the caller's access token.
 */
export const createClientWithToken = (accessToken: string) =>
  new ClientBuilder()
    .withProjectKey(readConfiguration().commerceTools.projectKey)
    .withExistingTokenFlow(`Bearer ${accessToken}`, { force: true })
    .withHttpMiddleware(httpMiddlewareOptions)
    .withUserAgentMiddleware(userAgentMiddlewareOptions)
    .build();
