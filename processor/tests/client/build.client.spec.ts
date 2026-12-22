import { describe, it, jest, expect } from '@jest/globals';
import { createClient, createClientWithToken } from '../../src/client/build.client';
import { ClientBuilder } from '@commercetools/ts-client';
import { authMiddlewareOptions } from '../../src/middleware/auth.middleware';
import { httpMiddlewareOptions } from '../../src/middleware/http.middleware';
import { LIBRARY_NAME, LIBRARY_VERSION } from '../../src/utils/constant.utils';

const builder = {
  withProjectKey: jest.fn().mockReturnThis(),
  withClientCredentialsFlow: jest.fn().mockReturnThis(),
  withExistingTokenFlow: jest.fn().mockReturnThis(),
  withHttpMiddleware: jest.fn().mockReturnThis(),
  withUserAgentMiddleware: jest.fn().mockReturnThis(),
  build: jest.fn(),
};

jest.mock('@commercetools/ts-client', () => ({
  ClientBuilder: jest.fn().mockImplementation(() => builder),
}));

jest.mock('../../src/utils/config.utils', () => ({
  readConfiguration: jest.fn(() => {
    return {
      commerceTools: {
        projectKey: 'test-project-key',
        region: 'europe-west1.gcp',
        clientId: 'test-client-id',
        clientSecret: 'test-client-secret',
      },
    };
  }),
}));

describe('createClient', () => {
  it('should create the client with the ts-client ClientBuilder', () => {
    createClient();

    expect(ClientBuilder).toHaveBeenCalledTimes(1);
    expect(builder.build).toHaveBeenCalledTimes(1);
  });

  it('should set the project key from the configuration', () => {
    createClient();

    expect(builder.withProjectKey).toHaveBeenCalledWith('test-project-key');
  });

  it('should use the client credentials flow and the http middleware options', () => {
    createClient();

    expect(builder.withClientCredentialsFlow).toHaveBeenCalledWith(authMiddlewareOptions);
    expect(builder.withHttpMiddleware).toHaveBeenCalledWith(httpMiddlewareOptions);
  });

  it('should send the connector library name and version as user agent', () => {
    createClient();

    expect(builder.withUserAgentMiddleware).toHaveBeenCalledWith({
      libraryName: LIBRARY_NAME,
      libraryVersion: LIBRARY_VERSION,
    });
  });
});

describe('createClientWithToken', () => {
  it('should call commercetools with the given token instead of the connector credentials', () => {
    jest.clearAllMocks();

    createClientWithToken('caller-token');

    expect(builder.withProjectKey).toHaveBeenCalledWith('test-project-key');
    expect(builder.withExistingTokenFlow).toHaveBeenCalledWith('Bearer caller-token', { force: true });
    expect(builder.withClientCredentialsFlow).not.toHaveBeenCalled();
    expect(builder.withHttpMiddleware).toHaveBeenCalledWith(httpMiddlewareOptions);
    expect(builder.build).toHaveBeenCalledTimes(1);
  });
});
