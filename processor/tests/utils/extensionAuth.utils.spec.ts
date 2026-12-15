import { describe, expect, it } from '@jest/globals';
import { buildExtensionAuthorizationHeader, createExtensionCallbackSecret } from '../../src/utils/extensionAuth.utils';

describe('Test extensionAuth.utils', () => {
  it('should derive a stable callback secret from the client secret', () => {
    expect(createExtensionCallbackSecret('test-client-secret')).toBe(
      '1b5b45cfa6250a834607e12529543af780a5a63de1c261c3c4054bf8ffb7da9a',
    );
  });

  it('should derive a different callback secret for a different client secret', () => {
    expect(createExtensionCallbackSecret('other-client-secret')).not.toBe(
      createExtensionCallbackSecret('test-client-secret'),
    );
  });

  it('should build a Basic header with the client ID and the callback secret', () => {
    const header = buildExtensionAuthorizationHeader('test-client-id', 'test-client-secret');
    const credentials = Buffer.from(header.substring(6), 'base64').toString('utf-8');

    expect(header.startsWith('Basic ')).toBe(true);
    expect(credentials).toBe('test-client-id:1b5b45cfa6250a834607e12529543af780a5a63de1c261c3c4054bf8ffb7da9a');
    expect(credentials).not.toContain('test-client-secret');
  });
});
