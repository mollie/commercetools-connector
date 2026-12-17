import validate from './validate';

describe('payment link settings validate', () => {
  it.each([
    { validityDays: 30, redirectUrl: '' },
    { validityDays: 1, redirectUrl: 'https://shop.example.com/thanks' },
    { validityDays: 100, redirectUrl: 'https://shop.example.com/thanks?x=1' },
  ])('should accept %p', (values) => {
    expect(validate(values)).toEqual({});
  });

  it.each([0, -1, 1.5, ''])(
    'should reject %p as validity in days',
    (validityDays) => {
      expect(
        validate({ validityDays: validityDays as number, redirectUrl: '' })
      ).toEqual({ validityDays: { invalid: true } });
    }
  );

  it.each(['http://shop.example.com/thanks', 'not a url', 'ftp://shop'])(
    'should reject %p as redirect URL',
    (redirectUrl) => {
      expect(validate({ validityDays: 30, redirectUrl })).toEqual({
        redirectUrl: { invalid: true },
      });
    }
  );
});
