jest.mock('../src/utils/logger.utils.ts', () => ({
  logger: {
    warn: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
    level: 'debug',
  },
}));

// Blocks real network calls. Specs that need fetch assign their own global.fetch mock.
const unmockedFetchUrls: string[] = [];

global.fetch = (async (input: Parameters<typeof fetch>[0]) => {
  unmockedFetchUrls.push(String(input));
  throw new Error('Network access is blocked in tests: mock global.fetch');
}) as typeof fetch;

afterEach(() => {
  const urls = unmockedFetchUrls.splice(0);
  if (urls.length) {
    throw new Error(`Unmocked fetch call(s): ${urls.join(', ')}`);
  }
});
