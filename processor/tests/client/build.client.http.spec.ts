import { describe, it, jest, expect, beforeAll, beforeEach, afterAll } from '@jest/globals';
import { Payment } from '@commercetools/platform-sdk';
import { checkIfCustomTypeExistsByKey } from '../../src/commercetools/customFields.commercetools';
import { updatePayment } from '../../src/commercetools/payment.commercetools';
import CustomError from '../../src/errors/custom.error';
import { VERSION_STRING } from '../../src/utils/constant.utils';

const REGION = 'unit-test.invalid';
const PROJECT_KEY = 'test-project-key';
const AUTH_HOST = `https://auth.${REGION}.commercetools.com`;
const API_HOST = `https://api.${REGION}.commercetools.com`;

jest.mock('../../src/utils/config.utils', () => ({
  ...(jest.requireActual('../../src/utils/config.utils') as object),
  readConfiguration: jest.fn(() => ({
    commerceTools: {
      projectKey: 'test-project-key',
      region: 'unit-test.invalid',
      clientId: 'test-client-id',
      clientSecret: 'test-client-secret',
    },
  })),
}));

type ApiResponse = { status: number; body: unknown };

const jsonResponse = ({ status, body }: ApiResponse) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let apiResponse: ApiResponse;
let fetchSpy: jest.SpiedFunction<typeof fetch>;

const apiCalls = () => fetchSpy.mock.calls.filter(([url]) => String(url).startsWith(API_HOST));
const requestHeader = (init: RequestInit | undefined, name: string) => new Headers(init?.headers).get(name);

describe('commercetools client over HTTP', () => {
  beforeAll(() => {
    fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).startsWith(AUTH_HOST)) {
        return jsonResponse({
          status: 200,
          body: { access_token: 'test-access-token', token_type: 'Bearer', expires_in: 172800, scope: 'default' },
        });
      }
      return jsonResponse(apiResponse);
    });
  });

  beforeEach(() => {
    fetchSpy.mockClear();
  });

  afterAll(() => {
    fetchSpy.mockRestore();
  });

  it('should send the request with the connector user agent and the bearer token', async () => {
    apiResponse = { status: 200, body: { id: 'type-id', key: 'sctm-type', version: 1 } };

    const type = await checkIfCustomTypeExistsByKey('sctm-type');

    expect(type).toEqual({ id: 'type-id', key: 'sctm-type', version: 1 });
    expect(apiCalls()).toHaveLength(1);
    const [url, init] = apiCalls()[0];
    expect(String(url)).toBe(`${API_HOST}/${PROJECT_KEY}/types/key=sctm-type`);
    expect(requestHeader(init, 'user-agent')).toContain(VERSION_STRING);
    expect(requestHeader(init, 'authorization')).toBe('Bearer test-access-token');
  });

  it('should treat a 404 response as a missing custom type', async () => {
    apiResponse = {
      status: 404,
      body: {
        statusCode: 404,
        message: "The Resource with key 'missing-type' was not found.",
        errors: [{ code: 'ResourceNotFound', message: "The Resource with key 'missing-type' was not found." }],
      },
    };

    await expect(checkIfCustomTypeExistsByKey('missing-type')).resolves.toBeNull();
  });

  it('should keep status code and message of a commercetools error when updating a payment', async () => {
    const message = 'Object 1 has a different version than expected. Expected: 1 - Actual: 2.';
    apiResponse = {
      status: 409,
      body: { statusCode: 409, message, errors: [{ code: 'ConcurrentModification', message, currentVersion: 2 }] },
    };

    const result = updatePayment({ id: 'payment-id', version: 1 } as Payment, [
      { action: 'setKey', key: 'payment-key' },
    ]);

    await expect(result).rejects.toBeInstanceOf(CustomError);
    await expect(result).rejects.toMatchObject({ statusCode: 409, message });
  });
});
