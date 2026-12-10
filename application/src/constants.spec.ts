// Cross-module contract: the processor reads the same container and key.
describe('constants', () => {
  it('should keep the payment link settings custom object address in sync with the processor', () => {
    const { SETTINGS_CONTAINER_NAME, PAYMENT_LINK_SETTINGS_KEY } =
      jest.requireActual('./constants');

    expect(SETTINGS_CONTAINER_NAME).toBe('sctm-app-settings');
    expect(PAYMENT_LINK_SETTINGS_KEY).toBe('payment-link');
  });
});
