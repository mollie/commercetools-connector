import { afterEach, beforeEach, describe, test, expect, it, jest } from '@jest/globals';
import {
  createCartUpdateActions,
  createMollieCreatePaymentParams,
  createMollieAddressFromCart,
  createMollieLineForAdditionalAmount,
  createMollieLinesFromCart,
  createMolliePaymentLinkParams,
  createPaymentLinkIdempotencyKey,
  createPaymentLinkWebhookUrl,
  mapCommercetoolsPaymentCustomFieldsToMollieListParams,
  removeSurchargeFromLinkSource,
} from '../../src/utils/map.utils';
import { Cart, CentPrecisionMoney, Payment } from '@commercetools/platform-sdk';
import { MethodEnum } from 'mollie-api-typescript/models';
import {
  MOLLIE_DISCOUNT_LINE_DESCRIPTION,
  MOLLIE_SHIPPING_LINE_DESCRIPTION,
  MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM,
  MOLLIE_SURCHARGE_LINE_DESCRIPTION,
} from '../../src/utils/constant.utils';
import { calculateDueDate, makeMollieAmount } from '../../src/utils/mollie.utils';
import {
  CustomPaymentMethod,
  MethodsListParams,
  PaymentCreateParams,
  PaymentLinkInput,
  PaymentLinkSource,
} from '../../src/types/mollie.types';

jest.mock('../../src/utils/mollie.utils.ts', () => ({
  // @ts-expect-error ignore type error
  ...jest.requireActual('../../src/utils/mollie.utils.ts'),
  // __esModule: true,
  calculateDueDate: jest.fn(),
}));

describe('Test map.utils.ts', () => {
  let mockCtPayment: Payment;
  let mockMolObject: MethodsListParams;
  test('call mapCommercetoolsPaymentCustomFieldsToMollieListParams()', async () => {
    mockCtPayment = {
      amountPlanned: {
        currencyCode: 'EUR',
        centAmount: 1000,
        fractionDigits: 2,
        type: 'centPrecision',
      },
      custom: {
        fields: {
          sctm_payment_methods_request: JSON.stringify({
            sequenceType: 'oneoff',
            locale: 'de_DE',
            billingCountry: 'DE',
            resouce: 'payments',
            includeWallets: 'applepay',
            orderLineCategories: 'demo,test,sandbox',
          }),
        },
      },
    } as unknown as Payment;

    mockMolObject = {
      amount: {
        value: '10.00',
        currency: 'EUR',
      },
      resource: 'payments',
      sequenceType: 'oneoff',
      locale: 'de_DE',
      billingCountry: 'DE',
      includeWallets: 'applepay',
      orderLineCategories: 'demo,test,sandbox',
    } as unknown as MethodsListParams;

    const response = await mapCommercetoolsPaymentCustomFieldsToMollieListParams(mockCtPayment);

    expect(mapCommercetoolsPaymentCustomFieldsToMollieListParams).toBeDefined();
    expect(response).toBeDefined();
    expect(response).toStrictEqual(mockMolObject);
  });
});

describe('createMollieCreatePaymentParams', () => {
  it('should able to create a mollie payment params from CommerceTools payment object for with method as creditcard', async () => {
    const cart = {
      id: 'cart-test-id',
    } as Cart;

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 1000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: 'creditcard',
      },
    };
    const extensionUrl = 'https://example.com/webhook';

    const mollieCreatePaymentParams = createMollieCreatePaymentParams(CTPayment, extensionUrl, 0, cart);
    const mollieAmount = makeMollieAmount(CTPayment.amountPlanned);

    expect(mollieCreatePaymentParams).toEqual({
      method: CTPayment.paymentMethodInfo.method,
      amount: {
        currency: mollieAmount.currency,
        value: mollieAmount.value,
      },
      webhookUrl: extensionUrl,
      lines: [],
    });
  });

  it('should able to create a mollie payment params from CommerceTools payment object for with method as creditcard and surcharge amount is not 0', async () => {
    const cart = {
      id: 'cart-test-id',
    } as Cart;

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 1000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: 'creditcard',
      },
    };
    const extensionUrl = 'https://example.com/webhook';

    const surchargeAmountInCent = 1000;

    const mollieCreatePaymentParams = createMollieCreatePaymentParams(
      CTPayment,
      extensionUrl,
      surchargeAmountInCent,
      cart,
    );
    const mollieAmount = {
      currency: CTPayment.amountPlanned.currencyCode,
      value: '20.00',
    };

    expect(mollieCreatePaymentParams).toEqual({
      method: CTPayment.paymentMethodInfo.method,
      amount: mollieAmount,
      webhookUrl: extensionUrl,
      lines: [
        {
          description: MOLLIE_SURCHARGE_LINE_DESCRIPTION,
          quantity: 1,
          quantityUnit: 'pcs',
          unitPrice: {
            currency: CTPayment.amountPlanned.currencyCode,
            value: '10.00',
          },
          totalAmount: {
            currency: CTPayment.amountPlanned.currencyCode,
            value: '10.00',
          },
        },
      ],
    });
  });

  it('should able to create a mollie payment params from CommerceTools payment object with method as creditcard which has custom field', async () => {
    const cart = {
      id: 'cart-test-id',
    } as Cart;

    const customFieldObject = {
      description: 'Test payment',
      locale: 'en_GB',
      redirectUrl: 'https://example.com/success',
      webhookUrl: 'https://example.com/webhook',
      cardToken: 'card_token_12345',
    };

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 1000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: 'creditcard',
      },
      custom: {
        type: {
          typeId: 'type',
          id: 'sctm_payment',
        },
        fields: {
          sctm_create_payment_request: JSON.stringify(customFieldObject),
        },
      },
    };
    const extensionUrl = 'https://example.com/webhook';

    const mollieCreatePaymentParams = createMollieCreatePaymentParams(CTPayment, extensionUrl, 0, cart);

    expect(mollieCreatePaymentParams).toEqual({
      method: 'creditcard',
      amount: {
        currency: 'EUR',
        value: '10.00',
      },
      locale: customFieldObject.locale,
      redirectUrl: customFieldObject.redirectUrl,
      webhookUrl: extensionUrl, // Always use our default webhook endpoint
      description: customFieldObject.description,
      cardToken: customFieldObject.cardToken,
      lines: [],
    });
  });

  it('should able to create a mollie payment params from CommerceTools payment object with method as ideal', async () => {
    const cart = {
      id: 'cart-test-id',
    } as Cart;

    const customFieldObject = {
      description: 'Test payment',
      locale: 'en_GB',
      redirectUrl: 'https://example.com/success',
      include: {
        'details.qrCode': {
          width: 100,
          height: 100,
          src: 'qr_code_url',
        },
      },
    };

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 1000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: MethodEnum.Ideal + ',ideal_TEST',
      },
      custom: {
        type: {
          typeId: 'type',
          id: 'sctm_payment',
        },
        fields: {
          sctm_create_payment_request: JSON.stringify(customFieldObject),
        },
      },
    };
    const extensionUrl = 'https://example.com/webhook';

    const mollieCreatePaymentParams: PaymentCreateParams = createMollieCreatePaymentParams(
      CTPayment,
      extensionUrl,
      0,
      cart,
    );
    expect(mollieCreatePaymentParams).toEqual({
      method: MethodEnum.Ideal,
      amount: {
        currency: 'EUR',
        value: '10.00',
      },
      locale: customFieldObject.locale,
      redirectUrl: customFieldObject.redirectUrl,
      webhookUrl: extensionUrl,
      description: customFieldObject.description,
      issuer: 'ideal_TEST',
      include: customFieldObject.include,
      lines: [],
    });
  });

  it('should able to create a mollie payment params from CommerceTools payment object with method as bancontact', async () => {
    const cart = {
      id: 'cart-test-id',
    } as Cart;

    const customFieldObject = {
      description: 'Test payment',
      locale: 'en_GB',
      redirectUrl: 'https://example.com/success',
      webhookUrl: 'https://example.com/webhook',
      include: {
        'details.qrCode': {
          width: 100,
          height: 100,
          src: 'qr_code_url',
        },
      },
    };

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 1000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: MethodEnum.Bancontact,
      },
      custom: {
        type: {
          typeId: 'type',
          id: 'sctm_payment',
        },
        fields: {
          sctm_create_payment_request: JSON.stringify(customFieldObject),
        },
      },
    };
    const extensionUrl = 'https://example.com/webhook';

    const mollieCreatePaymentParams: PaymentCreateParams = createMollieCreatePaymentParams(
      CTPayment,
      extensionUrl,
      0,
      cart,
    );
    expect(mollieCreatePaymentParams).toEqual({
      method: MethodEnum.Bancontact,
      amount: {
        currency: 'EUR',
        value: '10.00',
      },
      locale: customFieldObject.locale,
      redirectUrl: customFieldObject.redirectUrl,
      webhookUrl: extensionUrl,
      description: customFieldObject.description,
      include: customFieldObject.include,
      lines: [],
    });
  });

  it('should able to create a mollie payment params from CommerceTools payment object with method as banktransfer', async () => {
    const cart = {
      id: 'cart-test-id',
    } as Cart;

    const customFieldObject = {
      description: 'Test payment',
      locale: 'en_GB',
      redirectUrl: 'https://example.com/success',
      webhookUrl: 'https://example.com/webhook',
      billingAddress: {
        email: 'test@mollie.com',
      },
    };

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 1000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: MethodEnum.Banktransfer,
      },
      custom: {
        type: {
          typeId: 'type',
          id: 'sctm_payment',
        },
        fields: {
          sctm_create_payment_request: JSON.stringify(customFieldObject),
        },
      },
    };
    const extensionUrl = 'https://example.com/webhook';

    const dueDate = '2024-01-01';
    (calculateDueDate as jest.Mock).mockReturnValueOnce(dueDate);

    const mollieCreatePaymentParams: PaymentCreateParams = createMollieCreatePaymentParams(
      CTPayment,
      extensionUrl,
      0,
      cart,
    );

    expect(mollieCreatePaymentParams).toEqual({
      method: MethodEnum.Banktransfer,
      amount: {
        currency: 'EUR',
        value: '10.00',
      },
      locale: customFieldObject.locale,
      redirectUrl: customFieldObject.redirectUrl,
      webhookUrl: extensionUrl,
      description: customFieldObject.description,
      billingAddress: customFieldObject.billingAddress,
      dueDate,
      lines: [],
    });
  });

  it('should able to create a mollie payment params from CommerceTools payment object with method as przelewy24', async () => {
    const cart = {
      id: 'cart-test-id',
    } as Cart;

    const customFieldObject = {
      description: 'Test payment',
      locale: 'en_GB',
      redirectUrl: 'https://example.com/success',
      webhookUrl: 'https://example.com/webhook',
      billingEmail: 'test@mollie.com',
    };

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 1000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: MethodEnum.Przelewy24,
      },
      custom: {
        type: {
          typeId: 'type',
          id: 'sctm_payment',
        },
        fields: {
          sctm_create_payment_request: JSON.stringify(customFieldObject),
        },
      },
    };
    const extensionUrl = 'https://example.com/webhook';

    const mollieCreatePaymentParams: PaymentCreateParams = createMollieCreatePaymentParams(
      CTPayment,
      extensionUrl,
      0,
      cart,
    );
    expect(mollieCreatePaymentParams).toEqual({
      method: MethodEnum.Przelewy24,
      amount: {
        currency: 'EUR',
        value: '10.00',
      },
      locale: customFieldObject.locale,
      redirectUrl: customFieldObject.redirectUrl,
      webhookUrl: extensionUrl,
      description: customFieldObject.description,
      billingAddress: {
        email: customFieldObject.billingEmail,
      },
      lines: [],
    });
  });

  it('should able to create a mollie payment params from CommerceTools payment object with method as kbc', async () => {
    const cart = {
      id: 'cart-test-id',
    } as Cart;

    const customFieldObject = {
      description: 'Test payment',
      locale: 'en_GB',
      redirectUrl: 'https://example.com/success',
      webhookUrl: 'https://example.com/webhook',
    };

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 1000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: MethodEnum.Kbc,
      },
      custom: {
        type: {
          typeId: 'type',
          id: 'sctm_payment',
        },
        fields: {
          sctm_create_payment_request: JSON.stringify(customFieldObject),
        },
      },
    };
    const extensionUrl = 'https://example.com/webhook';

    const mollieCreatePaymentParams: PaymentCreateParams = createMollieCreatePaymentParams(
      CTPayment,
      extensionUrl,
      0,
      cart,
    );
    expect(mollieCreatePaymentParams).toEqual({
      method: MethodEnum.Kbc,
      amount: {
        currency: 'EUR',
        value: '10.00',
      },
      locale: customFieldObject.locale,
      redirectUrl: customFieldObject.redirectUrl,
      webhookUrl: extensionUrl,
      description: customFieldObject.description,
      lines: [],
    });
  });

  it('should able to create a mollie payment params from CommerceTools payment object with method as blik', () => {
    const cart = {
      id: 'cart-test-id',
    } as Cart;

    const customFieldObject = {
      description: 'Test payment',
      locale: 'en_GB',
      redirectUrl: 'https://example.com/success',
      webhookUrl: 'https://example.com/webhook',
      billingEmail: 'n.tran@shopmacher.de',
    };

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 1000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: CustomPaymentMethod.blik,
      },
      custom: {
        type: {
          typeId: 'type',
          id: 'sctm_payment',
        },
        fields: {
          sctm_create_payment_request: JSON.stringify(customFieldObject),
        },
      },
    };

    const extensionUrl = 'https://example.com/webhook';

    const mollieCreatePaymentParams: PaymentCreateParams = createMollieCreatePaymentParams(
      CTPayment,
      extensionUrl,
      0,
      cart,
    );
    expect(mollieCreatePaymentParams).toEqual({
      method: CustomPaymentMethod.blik,
      amount: {
        currency: 'EUR',
        value: '10.00',
      },
      locale: customFieldObject.locale,
      redirectUrl: customFieldObject.redirectUrl,
      webhookUrl: customFieldObject.webhookUrl,
      description: customFieldObject.description,
      billingAddress: {
        email: customFieldObject.billingEmail,
      },
      lines: [],
    });
  });

  it('should able to create a mollie payment params from CommerceTools payment object with method as applepay', async () => {
    const cart = {
      id: 'cart-test-id',
    } as Cart;

    const customFieldObject = {
      description: 'Test payment',
      locale: 'en_GB',
      redirectUrl: 'https://example.com/success',
      webhookUrl: 'https://example.com/webhook',
      applePayPaymentToken: '{"paymentData": {"version": "EC_v1", "data": "vK3BbrCbI/...."}}',
    };

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 1000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: MethodEnum.Applepay,
      },
      custom: {
        type: {
          typeId: 'type',
          id: 'sctm_payment',
        },
        fields: {
          sctm_create_payment_request: JSON.stringify(customFieldObject),
        },
      },
    };
    const extensionUrl = 'https://example.com/webhook';

    const mollieCreatePaymentParams: PaymentCreateParams = createMollieCreatePaymentParams(
      CTPayment,
      extensionUrl,
      0,
      cart,
    );
    expect(mollieCreatePaymentParams).toEqual({
      method: MethodEnum.Applepay,
      amount: {
        currency: 'EUR',
        value: '10.00',
      },
      locale: customFieldObject.locale,
      redirectUrl: customFieldObject.redirectUrl,
      webhookUrl: extensionUrl,
      description: customFieldObject.description,
      applePayPaymentToken: JSON.stringify(customFieldObject.applePayPaymentToken),
      lines: [],
    });
  });

  it('should able to create a mollie payment params from CommerceTools payment object with method as paypal', async () => {
    const cart = {
      id: 'cart-test-id',
    } as Cart;

    const customFieldObject = {
      description: 'Test payment',
      locale: 'en_GB',
      redirectUrl: 'https://example.com/success',
      webhookUrl: 'https://example.com/webhook',
      sessionId: '12345',
      digitalGoods: true,
    };

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 1000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: MethodEnum.Paypal,
      },
      custom: {
        type: {
          typeId: 'type',
          id: 'sctm_payment',
        },
        fields: {
          sctm_create_payment_request: JSON.stringify(customFieldObject),
        },
      },
    };
    const extensionUrl = 'https://example.com/webhook';

    const mollieCreatePaymentParams: PaymentCreateParams = createMollieCreatePaymentParams(
      CTPayment,
      extensionUrl,
      0,
      cart,
    );
    expect(mollieCreatePaymentParams).toEqual({
      method: MethodEnum.Paypal,
      amount: {
        currency: 'EUR',
        value: '10.00',
      },
      locale: customFieldObject.locale,
      redirectUrl: customFieldObject.redirectUrl,
      webhookUrl: extensionUrl,
      description: customFieldObject.description,
      sessionId: customFieldObject.sessionId,
      digitalGoods: customFieldObject.digitalGoods,
      lines: [],
    });
  });

  it('should able to create a mollie payment params from CommerceTools payment object with method as giftcard', async () => {
    const cart = {
      id: 'cart-test-id',
    } as Cart;

    const customFieldObject = {
      description: 'Test payment',
      locale: 'en_GB',
      redirectUrl: 'https://example.com/success',
      webhookUrl: 'https://example.com/webhook',
      voucherNumber: '12345',
      voucherPin: '9999',
    };

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 1000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: MethodEnum.Giftcard,
      },
      custom: {
        type: {
          typeId: 'type',
          id: 'sctm_payment',
        },
        fields: {
          sctm_create_payment_request: JSON.stringify(customFieldObject),
        },
      },
    };
    const extensionUrl = 'https://example.com/webhook';

    const mollieCreatePaymentParams: PaymentCreateParams = createMollieCreatePaymentParams(
      CTPayment,
      extensionUrl,
      0,
      cart,
    );
    expect(mollieCreatePaymentParams).toEqual({
      method: MethodEnum.Giftcard,
      amount: {
        currency: 'EUR',
        value: '10.00',
      },
      locale: customFieldObject.locale,
      redirectUrl: customFieldObject.redirectUrl,
      webhookUrl: extensionUrl,
      description: customFieldObject.description,
      voucherNumber: customFieldObject.voucherNumber,
      voucherPin: customFieldObject.voucherPin,
      lines: [],
    });
  });

  it('should able to create a mollie payment params from CommerceTools payment object including lineItems', async () => {
    const cart = {
      id: 'cart-test-id',
    } as Cart;

    const customFieldObject = {
      description: 'Test payment',
      locale: 'en_GB',
      redirectUrl: 'https://example.com/success',
      webhookUrl: 'https://example.com/webhook',
      lines: [
        {
          description: 'Item 1',
          quantity: 1,
          quantityUnit: 'pcs',
          unitPrice: { currency: 'EUR', value: '10.00' },
          totalAmount: { currency: 'EUR', value: '10.00' },
          sku: 'TEST1',
          imageUrl: 'https://example.com/image1.jpg',
          productUrl: 'https://example.com/product1',
        },
        {
          description: 'Item 2',
          quantity: 1,
          quantityUnit: 'pcs',
          unitPrice: { currency: 'EUR', value: '10.00' },
          totalAmount: { currency: 'EUR', value: '10.00' },
          sku: 'TEST2',
          imageUrl: 'https://example.com/image2.jpg',
          productUrl: 'https://example.com/product2',
        },
      ],
    };

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 2000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: MethodEnum.Paypal,
      },
      custom: {
        type: {
          typeId: 'type',
          id: 'sctm_payment',
        },
        fields: {
          sctm_create_payment_request: JSON.stringify(customFieldObject),
        },
      },
    };
    const extensionUrl = 'https://example.com/webhook';

    const mollieCreatePaymentParams: PaymentCreateParams = createMollieCreatePaymentParams(
      CTPayment,
      extensionUrl,
      0,
      cart,
    );
    expect(mollieCreatePaymentParams).toEqual({
      method: MethodEnum.Paypal,
      amount: {
        currency: 'EUR',
        value: '20.00',
      },
      locale: customFieldObject.locale,
      redirectUrl: customFieldObject.redirectUrl,
      webhookUrl: extensionUrl,
      description: customFieldObject.description,
      lines: customFieldObject.lines,
    });
  });

  it('should be able to create mollie payment params including billing email address with payment przelewy24', async () => {
    const cart = {
      id: 'cart-test-id',
      shippingInfo: {},
    } as Cart;

    const customFieldObject = {
      description: 'Test payment',
      locale: 'en_GB',
      redirectUrl: 'https://example.com/success',
      webhookUrl: 'https://example.com/webhook',
      billingEmail: 'dummy@gmail.com',
    };

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 2000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: MethodEnum.Przelewy24,
      },
      custom: {
        type: {
          typeId: 'type',
          id: 'sctm_payment',
        },
        fields: {
          sctm_create_payment_request: JSON.stringify(customFieldObject),
        },
      },
    };

    const extensionUrl = 'https://example.com/webhook';

    const mollieCreatePaymentParams: PaymentCreateParams = createMollieCreatePaymentParams(
      CTPayment,
      extensionUrl,
      0,
      cart,
    );

    expect(mollieCreatePaymentParams).toEqual({
      method: MethodEnum.Przelewy24,
      amount: {
        currency: 'EUR',
        value: '20.00',
      },
      locale: customFieldObject.locale,
      redirectUrl: customFieldObject.redirectUrl,
      webhookUrl: extensionUrl,
      description: customFieldObject.description,
      billingAddress: {
        email: customFieldObject.billingEmail,
      },
      lines: [],
    });
  });

  it('should able to create a mollie payment params from CommerceTools payment object including a line item for shipping amount', async () => {
    const cart = {
      id: 'cart-test-id',
      shippingInfo: {
        price: {
          type: 'centPrecision',
          currencyCode: 'EUR',
          centAmount: 5000,
          fractionDigits: 2,
        },
      },
    } as Cart;

    const customFieldObject = {
      description: 'Test payment',
      locale: 'en_GB',
      redirectUrl: 'https://example.com/success',
      webhookUrl: 'https://example.com/webhook',
      lines: [
        {
          description: 'Item 1',
          quantity: 1,
          quantityUnit: 'pcs',
          unitPrice: { currency: 'EUR', value: '10.00' },
          totalAmount: { currency: 'EUR', value: '10.00' },
          sku: 'TEST1',
          imageUrl: 'https://example.com/image1.jpg',
          productUrl: 'https://example.com/product1',
        },
        {
          description: 'Item 2',
          quantity: 1,
          quantityUnit: 'pcs',
          unitPrice: { currency: 'EUR', value: '10.00' },
          totalAmount: { currency: 'EUR', value: '10.00' },
          sku: 'TEST2',
          imageUrl: 'https://example.com/image2.jpg',
          productUrl: 'https://example.com/product2',
        },
      ],
    };

    const mollieLines = Object.assign([], customFieldObject.lines as Array<any>);
    mollieLines.push({
      description: MOLLIE_SHIPPING_LINE_DESCRIPTION,
      quantity: 1,
      quantityUnit: 'pcs',
      unitPrice: {
        currency: 'EUR',
        value: '50.00',
      },
      totalAmount: {
        currency: 'EUR',
        value: '50.00',
      },
    });

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 2000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: MethodEnum.Paypal,
      },
      custom: {
        type: {
          typeId: 'type',
          id: 'sctm_payment',
        },
        fields: {
          sctm_create_payment_request: JSON.stringify(customFieldObject),
        },
      },
    };

    const extensionUrl = 'https://example.com/webhook';

    const mollieCreatePaymentParams: PaymentCreateParams = createMollieCreatePaymentParams(
      CTPayment,
      extensionUrl,
      0,
      cart,
    );
    expect(mollieCreatePaymentParams).toEqual({
      method: MethodEnum.Paypal,
      amount: {
        currency: 'EUR',
        value: '20.00',
      },
      locale: customFieldObject.locale,
      redirectUrl: customFieldObject.redirectUrl,
      webhookUrl: extensionUrl,
      description: customFieldObject.description,
      lines: mollieLines,
    });
  });

  it('should able to create a mollie payment params from CommerceTools payment object including a line item with discounted price for shipping amount', async () => {
    const cart = {
      id: 'cart-test-id',
      shippingInfo: {
        price: {
          type: 'centPrecision',
          currencyCode: 'EUR',
          centAmount: 5000,
          fractionDigits: 2,
        },
        discountedPrice: {
          value: {
            type: 'centPrecision',
            currencyCode: 'EUR',
            centAmount: 2000,
            fractionDigits: 2,
          },
        },
      },
    } as Cart;

    const customFieldObject = {
      description: 'Test payment',
      locale: 'en_GB',
      redirectUrl: 'https://example.com/success',
      webhookUrl: 'https://example.com/webhook',
      lines: [
        {
          description: 'Item 1',
          quantity: 1,
          quantityUnit: 'pcs',
          unitPrice: { currency: 'EUR', value: '10.00' },
          totalAmount: { currency: 'EUR', value: '10.00' },
          sku: 'TEST1',
          imageUrl: 'https://example.com/image1.jpg',
          productUrl: 'https://example.com/product1',
        },
        {
          description: 'Item 2',
          quantity: 1,
          quantityUnit: 'pcs',
          unitPrice: { currency: 'EUR', value: '10.00' },
          totalAmount: { currency: 'EUR', value: '10.00' },
          sku: 'TEST2',
          imageUrl: 'https://example.com/image2.jpg',
          productUrl: 'https://example.com/product2',
        },
      ],
    };

    const mollieLines = Object.assign([], customFieldObject.lines as Array<any>);
    mollieLines.push({
      description: MOLLIE_SHIPPING_LINE_DESCRIPTION,
      quantity: 1,
      quantityUnit: 'pcs',
      unitPrice: {
        currency: 'EUR',
        value: '20.00',
      },
      totalAmount: {
        currency: 'EUR',
        value: '20.00',
      },
    });

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 2000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: MethodEnum.Paypal,
      },
      custom: {
        type: {
          typeId: 'type',
          id: 'sctm_payment',
        },
        fields: {
          sctm_create_payment_request: JSON.stringify(customFieldObject),
        },
      },
    };

    const extensionUrl = 'https://example.com/webhook';

    const mollieCreatePaymentParams: PaymentCreateParams = createMollieCreatePaymentParams(
      CTPayment,
      extensionUrl,
      0,
      cart,
    );
    expect(mollieCreatePaymentParams).toEqual({
      method: MethodEnum.Paypal,
      amount: {
        currency: 'EUR',
        value: '20.00',
      },
      locale: customFieldObject.locale,
      redirectUrl: customFieldObject.redirectUrl,
      webhookUrl: extensionUrl,
      description: customFieldObject.description,
      lines: mollieLines,
    });
  });

  it('should able to create a mollie payment params from CommerceTools payment object with method as klarna', async () => {
    const cart = {
      id: 'cart-test-id',
    } as Cart;

    const customFieldObject = {
      description: 'Test payment',
      locale: 'en_GB',
      redirectUrl: 'https://example.com/success',
      webhookUrl: 'https://example.com/webhook',
    };

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 1000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: MethodEnum.Klarna,
      },
      custom: {
        type: {
          typeId: 'type',
          id: 'sctm_payment',
        },
        fields: {
          sctm_create_payment_request: JSON.stringify(customFieldObject),
        },
      },
    };
    const extensionUrl = 'https://example.com/webhook';

    const mollieCreatePaymentParams: PaymentCreateParams = createMollieCreatePaymentParams(
      CTPayment,
      extensionUrl,
      0,
      cart,
    );

    expect(mollieCreatePaymentParams).toEqual({
      method: MethodEnum.Klarna,
      amount: {
        currency: 'EUR',
        value: '10.00',
      },
      locale: customFieldObject.locale,
      redirectUrl: customFieldObject.redirectUrl,
      webhookUrl: extensionUrl,
      description: customFieldObject.description,
      lines: [],
    });
  });

  it('should able to create a mollie payment params including both surcharge and shipping lines', async () => {
    const cart = {
      id: 'cart-test-id',
      shippingInfo: {
        price: {
          type: 'centPrecision',
          currencyCode: 'EUR',
          centAmount: 5000,
          fractionDigits: 2,
        },
      },
    } as Cart;

    const customFieldObject = {
      description: 'Test payment',
      locale: 'en_GB',
      redirectUrl: 'https://example.com/success',
      webhookUrl: 'https://example.com/webhook',
    };

    const CTPayment: Payment = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      version: 1,
      createdAt: '2024-07-04T14:07:35.625Z',
      lastModifiedAt: '2024-07-04T14:07:35.625Z',
      amountPlanned: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 1000,
        fractionDigits: 2,
      },
      paymentStatus: {},
      transactions: [],
      interfaceInteractions: [],
      paymentMethodInfo: {
        method: MethodEnum.Klarna,
      },
      custom: {
        type: {
          typeId: 'type',
          id: 'sctm_payment',
        },
        fields: {
          sctm_create_payment_request: JSON.stringify(customFieldObject),
        },
      },
    };
    const extensionUrl = 'https://example.com/webhook';
    const surchargeAmountInCent = 1500;

    const mollieCreatePaymentParams: PaymentCreateParams = createMollieCreatePaymentParams(
      CTPayment,
      extensionUrl,
      surchargeAmountInCent,
      cart,
    );

    expect(mollieCreatePaymentParams).toEqual({
      method: MethodEnum.Klarna,
      amount: {
        currency: 'EUR',
        value: '25.00',
      },
      locale: customFieldObject.locale,
      redirectUrl: customFieldObject.redirectUrl,
      webhookUrl: extensionUrl,
      description: customFieldObject.description,
      lines: [
        {
          description: MOLLIE_SURCHARGE_LINE_DESCRIPTION,
          quantity: 1,
          quantityUnit: 'pcs',
          unitPrice: {
            currency: 'EUR',
            value: '15.00',
          },
          totalAmount: {
            currency: 'EUR',
            value: '15.00',
          },
        },
        {
          description: MOLLIE_SHIPPING_LINE_DESCRIPTION,
          quantity: 1,
          quantityUnit: 'pcs',
          unitPrice: {
            currency: 'EUR',
            value: '50.00',
          },
          totalAmount: {
            currency: 'EUR',
            value: '50.00',
          },
        },
      ],
    });
  });
});

describe('Test createCartUpdateActions', () => {
  it('should able to create cart update actions including only insert new custom line item', async () => {
    const cart = {
      customLineItems: [],
      shippingInfo: {
        taxCategory: {
          id: '123',
        },
      },
    } as unknown as Cart;
    const ctPayment = {
      amountPlanned: {
        centAmount: 10000,
        fractionDigits: 2,
        currencyCode: 'EUR',
      },
    } as Payment;
    const surchargeAmountInCent = 10;

    const expectedResult = [
      {
        action: 'addCustomLineItem',
        name: {
          en: MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM,
          de: MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM,
        },
        quantity: 1,
        slug: MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM,
        money: {
          centAmount: surchargeAmountInCent,
          currencyCode: ctPayment.amountPlanned.currencyCode,
        },
        taxCategory: {
          id: cart.shippingInfo?.taxCategory?.id,
        },
      },
    ];

    expect(createCartUpdateActions(cart, ctPayment, surchargeAmountInCent)).toEqual(expectedResult);
  });

  it('should able to create cart update actions including remove the existing custom line item and insert new custom line item', async () => {
    const mollieSurchargeCustomLine = {
      id: '5c8b0375-305a-4f19-ae8e-07806b101999',
      key: MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM,
    };

    const cart = {
      customLineItems: [mollieSurchargeCustomLine],
      shippingInfo: {
        taxCategory: {
          id: '123',
        },
      },
    } as unknown as Cart;
    const ctPayment = {
      amountPlanned: {
        centAmount: 10000,
        fractionDigits: 2,
        currencyCode: 'EUR',
      },
    } as Payment;
    const surchargeAmountInCent = 10;

    const expectedResult = [
      {
        action: 'removeCustomLineItem',
        customLineItemId: mollieSurchargeCustomLine.id,
      },
      {
        action: 'addCustomLineItem',
        name: {
          en: MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM,
          de: MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM,
        },
        quantity: 1,
        slug: MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM,
        money: {
          centAmount: surchargeAmountInCent,
          // centAmount: surchargeAmount,
          currencyCode: ctPayment.amountPlanned.currencyCode,
        },
        taxCategory: {
          id: cart.shippingInfo?.taxCategory?.id,
        },
      },
    ];

    expect(createCartUpdateActions(cart, ctPayment, surchargeAmountInCent)).toEqual(expectedResult);
  });
});

describe('Test createMollieLineForAdditionalAmount', () => {
  it('should return a Mollie line for the surcharge amount', () => {
    const surchargeAmountInCent = 1020;
    const fractionDigits = 2;
    const currency = 'EUR';

    const expected = {
      description: MOLLIE_SURCHARGE_LINE_DESCRIPTION,
      quantity: 1,
      quantityUnit: 'pcs',
      unitPrice: {
        currency,
        value: '10.20',
      },
      totalAmount: {
        currency,
        value: '10.20',
      },
    };

    expect(
      createMollieLineForAdditionalAmount(
        MOLLIE_SURCHARGE_LINE_DESCRIPTION,
        surchargeAmountInCent,
        fractionDigits,
        currency,
      ),
    ).toStrictEqual(expected);
  });
});

describe('Test payment link mapping', () => {
  const extensionUrl = 'https://processor.example.com/processor';
  const ctPaymentId = 'ct-payment-id';
  const now = new Date('2026-12-09T10:00:00.000Z');

  const source: PaymentLinkSource = {
    amount: { currency: 'EUR', value: '12.00' },
    description: 'Order 1',
    lines: [
      {
        description: 'Product',
        quantity: 1,
        unitPrice: { currency: 'EUR', value: '10.00' },
        totalAmount: { currency: 'EUR', value: '10.00' },
      },
      {
        description: MOLLIE_SURCHARGE_LINE_DESCRIPTION,
        quantity: 1,
        unitPrice: { currency: 'EUR', value: '2.00' },
        totalAmount: { currency: 'EUR', value: '2.00' },
      },
    ],
    billingAddress: { givenName: 'Billing', email: 'billing@example.com' },
    shippingAddress: { givenName: 'Shipping' },
  };

  const input = (overrides: Partial<PaymentLinkInput> = {}): PaymentLinkInput => ({
    ctPaymentId,
    idempotencySource: 'tr_failed',
    source,
    extensionUrl,
    settings: { validityDays: 30 },
    ...overrides,
  });

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(now);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('createPaymentLinkWebhookUrl should point to the webhook route of the extension origin with ctPaymentId', () => {
    expect(createPaymentLinkWebhookUrl(extensionUrl, ctPaymentId)).toBe(
      'https://processor.example.com/webhook?ctPaymentId=ct-payment-id',
    );
  });

  it('createPaymentLinkWebhookUrl should drop path and query of the extension url', () => {
    expect(createPaymentLinkWebhookUrl('https://processor.example.com:8443/a/processor?x=1', ctPaymentId)).toBe(
      'https://processor.example.com:8443/webhook?ctPaymentId=ct-payment-id',
    );
  });

  it('createPaymentLinkIdempotencyKey should combine the CT payment id and the source id', () => {
    expect(createPaymentLinkIdempotencyKey(ctPaymentId, 'tr_failed')).toBe('ct-payment-id_tr_failed');
  });

  it('createMolliePaymentLinkParams should build a single-use link request with idempotency key', () => {
    const params = createMolliePaymentLinkParams(input({ settings: { validityDays: 30 } }));

    expect(params).toStrictEqual({
      idempotencyKey: 'ct-payment-id_tr_failed',
      requestBody: {
        amount: source.amount,
        description: source.description,
        reusable: false,
        expiresAt: '2027-01-08T10:00:00.000Z',
        webhookUrl: 'https://processor.example.com/webhook?ctPaymentId=ct-payment-id',
        lines: source.lines,
        billingAddress: source.billingAddress,
        shippingAddress: source.shippingAddress,
      },
    });
  });

  it('createMolliePaymentLinkParams should compute expiresAt from the configured validity', () => {
    const params = createMolliePaymentLinkParams(input({ settings: { validityDays: 7 } }));

    expect(params.requestBody?.expiresAt).toBe('2026-12-16T10:00:00.000Z');
  });

  it('createMolliePaymentLinkParams should compute expiresAt from validFrom when given', () => {
    const params = createMolliePaymentLinkParams(
      input({ settings: { validityDays: 7 }, validFrom: '2026-12-01T08:30:00+00:00' }),
    );

    expect(params.requestBody?.expiresAt).toBe('2026-12-08T08:30:00.000Z');
  });

  it('createMolliePaymentLinkParams should send the configured redirect url', () => {
    const params = createMolliePaymentLinkParams(
      input({ settings: { validityDays: 30, redirectUrl: 'https://shop.example.com/thanks' } }),
    );

    expect(params.requestBody?.redirectUrl).toBe('https://shop.example.com/thanks');
  });

  it('createMolliePaymentLinkParams should omit redirectUrl without config', () => {
    const params = createMolliePaymentLinkParams(input({ settings: { validityDays: 30, redirectUrl: '' } }));

    expect(params.requestBody).not.toHaveProperty('redirectUrl');
  });

  it('createMolliePaymentLinkParams should omit missing lines and addresses', () => {
    const params = createMolliePaymentLinkParams(
      input({ source: { amount: source.amount, description: source.description, lines: null } }),
    );

    expect(params.requestBody).not.toHaveProperty('lines');
    expect(params.requestBody).not.toHaveProperty('billingAddress');
    expect(params.requestBody).not.toHaveProperty('shippingAddress');
  });

  it('removeSurchargeFromLinkSource should drop the surcharge line and use amountPlanned', () => {
    const result = removeSurchargeFromLinkSource(source, {
      type: 'centPrecision',
      currencyCode: 'EUR',
      centAmount: 1000,
      fractionDigits: 2,
    });

    expect(result).toStrictEqual({
      ...source,
      amount: { currency: 'EUR', value: '10.00' },
      lines: [source.lines?.[0]],
    });
  });

  it('removeSurchargeFromLinkSource should keep a source without lines', () => {
    const result = removeSurchargeFromLinkSource(
      { amount: source.amount, description: source.description },
      { type: 'centPrecision', currencyCode: 'EUR', centAmount: 1000, fractionDigits: 2 },
    );

    expect(result.lines).toBeUndefined();
    expect(result.amount).toEqual({ currency: 'EUR', value: '10.00' });
  });
});

describe('Test cart mapping for payment links', () => {
  const eur = (centAmount: number) => ({ type: 'centPrecision', currencyCode: 'EUR', centAmount, fractionDigits: 2 });
  const taxRate = { amount: 0.19 };

  const cart = {
    locale: 'de',
    lineItems: [
      {
        name: { en: 'Shirt', de: 'Hemd' },
        variant: { sku: 'SKU-1' },
        quantity: 3,
        totalPrice: eur(1681),
        taxedPrice: { totalGross: eur(2000) },
        taxRate,
      },
    ],
    customLineItems: [
      { name: { en: 'Gift wrap' }, quantity: 1, totalPrice: eur(500), taxedPrice: { totalGross: eur(500) }, taxRate },
      { key: MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM, name: { en: 'Surcharge' }, quantity: 1, totalPrice: eur(200) },
    ],
    shippingInfo: { price: eur(496), taxedPrice: { totalGross: eur(590) }, taxRate },
    discountOnTotalPrice: { discountedAmount: eur(84), discountedGrossAmount: eur(100) },
  } as unknown as Cart;

  it('createMollieLinesFromCart should map line items, custom line items, shipping and the total discount', () => {
    expect(createMollieLinesFromCart(cart, eur(2990) as CentPrecisionMoney)).toStrictEqual([
      {
        description: 'Hemd',
        quantity: 3,
        unitPrice: { currency: 'EUR', value: '6.67' },
        discountAmount: { currency: 'EUR', value: '0.01' },
        totalAmount: { currency: 'EUR', value: '20.00' },
        vatRate: '19.00',
        vatAmount: { currency: 'EUR', value: '3.19' },
        sku: 'SKU-1',
      },
      {
        description: 'Gift wrap',
        quantity: 1,
        unitPrice: { currency: 'EUR', value: '5.00' },
        totalAmount: { currency: 'EUR', value: '5.00' },
        vatRate: '19.00',
        vatAmount: { currency: 'EUR', value: '0.80' },
      },
      {
        type: 'shipping_fee',
        description: MOLLIE_SHIPPING_LINE_DESCRIPTION,
        quantity: 1,
        unitPrice: { currency: 'EUR', value: '5.90' },
        totalAmount: { currency: 'EUR', value: '5.90' },
        vatRate: '19.00',
        vatAmount: { currency: 'EUR', value: '0.94' },
      },
      {
        type: 'discount',
        description: MOLLIE_DISCOUNT_LINE_DESCRIPTION,
        quantity: 1,
        unitPrice: { currency: 'EUR', value: '-1.00' },
        totalAmount: { currency: 'EUR', value: '-1.00' },
      },
    ]);
  });

  it('createMollieLinesFromCart should use net prices without vat when the cart has no taxes', () => {
    const untaxedCart = {
      lineItems: [{ name: { en: 'Shirt' }, quantity: 2, totalPrice: eur(1000) }],
      customLineItems: [],
    } as unknown as Cart;

    expect(createMollieLinesFromCart(untaxedCart, eur(1000) as CentPrecisionMoney)).toStrictEqual([
      {
        description: 'Shirt',
        quantity: 2,
        unitPrice: { currency: 'EUR', value: '5.00' },
        totalAmount: { currency: 'EUR', value: '10.00' },
      },
    ]);
  });

  it('createMollieLinesFromCart should return undefined when the lines do not add up to the amount', () => {
    expect(createMollieLinesFromCart(cart, eur(3000) as CentPrecisionMoney)).toBeUndefined();
  });

  it('createMollieAddressFromCart should map a commercetools address', () => {
    expect(
      createMollieAddressFromCart(
        {
          firstName: 'Jane',
          lastName: 'Doe',
          company: 'ACME',
          streetName: 'Main St',
          streetNumber: '1',
          additionalStreetInfo: 'Floor 2',
          postalCode: '1000 AA',
          city: 'Amsterdam',
          region: 'NH',
          country: 'NL',
          phone: '+31000000000',
          email: 'jane@example.com',
        },
        'fallback@example.com',
      ),
    ).toStrictEqual({
      givenName: 'Jane',
      familyName: 'Doe',
      organizationName: 'ACME',
      streetAndNumber: 'Main St 1',
      streetAdditionalInfo: 'Floor 2',
      postalCode: '1000 AA',
      city: 'Amsterdam',
      region: 'NH',
      country: 'NL',
      phone: '+31000000000',
      email: 'jane@example.com',
    });
  });

  it('createMollieAddressFromCart should use the fallback email and drop empty fields', () => {
    expect(createMollieAddressFromCart({ country: 'DE' }, 'fallback@example.com')).toStrictEqual({
      country: 'DE',
      email: 'fallback@example.com',
    });
  });

  it('createMollieAddressFromCart should return undefined without an address', () => {
    expect(createMollieAddressFromCart(undefined, 'fallback@example.com')).toBeUndefined();
  });
});
