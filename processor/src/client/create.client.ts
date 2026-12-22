import { createClient, createClientWithToken } from './build.client';
import { ByProjectKeyRequestBuilder, createApiBuilderFromCtpClient } from '@commercetools/platform-sdk';
import { readConfiguration } from '../utils/config.utils';

/**
 * Create client with apiRoot which can now be used to build requests to de Composable Commerce API
 */
export const createApiRoot = ((root?: ByProjectKeyRequestBuilder) => () => {
  if (root) {
    return root;
  }

  root = createApiBuilderFromCtpClient(createClient()).withProjectKey({
    projectKey: readConfiguration().commerceTools.projectKey,
  });

  return root;
})();

/**
 * Example code to get the Project details
 * This code has the same effect as sending a GET
 * request to the commercetools Composable Commerce API without any endpoints.
 *
 * @returns {Promise<ClientResponse<Project>>} apiRoot
 */
export const getProject = async () => {
  return await createApiRoot().get().execute();
};

/**
 * Create an apiRoot that uses the caller's access token
 */
export const createApiRootWithToken = (accessToken: string): ByProjectKeyRequestBuilder =>
  createApiBuilderFromCtpClient(createClientWithToken(accessToken)).withProjectKey({
    projectKey: readConfiguration().commerceTools.projectKey,
  });
