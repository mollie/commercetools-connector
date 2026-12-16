import { ConnectorActions, CustomFields, MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM } from '../../src/utils/constant.utils';
import { describe, test, expect, jest } from '@jest/globals';
import {
  addCustomLineItem,
  addInterfaceInteraction,
  changeTransactionInteractionId,
  changeTransactionState,
  changeTransactionTimestamp,
  removeCustomLineItem,
  setCustomFields,
  setTransactionCustomField,
  setTransactionCustomType,
} from '../../src/commercetools/action.commercetools';
import { CTTransactionState, CreateInterfaceInteractionParams } from '../../src/types/commercetools.types';
import { randomUUID } from 'node:crypto';

const mockDate = new Date().toISOString();
jest.mock('../../src/utils/app.utils', () => ({
  createDateNowString: () => mockDate,
}));

const uuid = '5c8b0375-305a-4f19-ae8e-07806b101999';
jest.mock('node:crypto', () => ({
  ...jest.requireActual<typeof import('node:crypto')>('node:crypto'),
  randomUUID: jest.fn(() => uuid),
}));

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const interactionParamsWithoutId: CreateInterfaceInteractionParams = {
  sctm_action_type: ConnectorActions.CreatePayment,
  sctm_request: '{}',
  sctm_response: '{}',
};

describe('Test actions.utils.ts', () => {
  test.each([
    {
      fieldName: 'example_custom_field_name',
      fieldValue: 'example_custom_field_value',
    },
    {
      fieldName: 'example_custom_field_name',
      fieldValue: '',
    },
  ])('call setCustomFields with fieldName:%s and fieldValue:%s', async ({ fieldName, fieldValue }) => {
    const response = setCustomFields(fieldName, fieldValue);
    expect(response).toBeDefined();
    expect(response.action).toBe('setCustomField');
    expect(response.name).toBe(fieldName);
    expect(response.value).toBe(fieldValue);
  });

  test('call setCustomFields with no empty fields', async () => {
    const response = setCustomFields('', '');
    expect(response).toBeDefined();
    expect(response.action).toBe('setCustomField');
    expect(response.name).toBeFalsy();
    expect(response.value).toBeFalsy();
  });

  test('should able to return the correct addInterfaceInteraction action', () => {
    const requestValueObject = {
      transactionId: 'commercetools-payment-transaction-id',
      paymentMethod: 'creditcard',
    };

    const responseValueObject = {
      molliePaymentId: 'tr_7UhSN1zuXS',
      checkoutUrl: 'https://www.mollie.com/checkout/creditcard/7UhSN1zuXS',
      transactionId: 'commercetools-payment-transaction-id',
    };

    const params: CreateInterfaceInteractionParams = {
      sctm_id: '123456789',
      sctm_action_type: ConnectorActions.CreatePayment,
      sctm_request: JSON.stringify(requestValueObject),
      sctm_response: JSON.stringify(responseValueObject),
      sctm_created_at: '2024-07-04T14:07:35+00:00',
    };

    const actual = addInterfaceInteraction(params);

    expect(actual).toEqual({
      action: 'addInterfaceInteraction',
      type: {
        key: 'sctm_interface_interaction_type',
      },
      fields: {
        sctm_id: params.sctm_id,
        sctm_action_type: params.sctm_action_type,
        sctm_created_at: params.sctm_created_at,
        sctm_request: params.sctm_request,
        sctm_response: params.sctm_response,
      },
    });
  });

  test('should generate the interface interaction id with randomUUID when sctm_id is missing', () => {
    const actual = addInterfaceInteraction(interactionParamsWithoutId);

    expect(randomUUID).toHaveBeenCalledTimes(1);
    expect(actual.fields.sctm_id).toBe(uuid);
  });

  test('should keep the given sctm_id without generating a new one', () => {
    const actual = addInterfaceInteraction({ ...interactionParamsWithoutId, sctm_id: '123456789' });

    expect(randomUUID).not.toHaveBeenCalled();
    expect(actual.fields.sctm_id).toBe('123456789');
  });

  test('should generate a v4 UUID as interface interaction id', () => {
    const { randomUUID: actualRandomUUID } = jest.requireActual<typeof import('node:crypto')>('node:crypto');
    jest.mocked(randomUUID).mockImplementationOnce(actualRandomUUID);

    const actual = addInterfaceInteraction(interactionParamsWithoutId);

    expect(actual.fields.sctm_id).toMatch(UUID_V4_PATTERN);
  });

  test('should able to return the correct changeTransactionInteractionId action', () => {
    const id = 'commerce-tools-transaction-id';
    const interactionId = 'mollie-payment-id';

    const actual = changeTransactionInteractionId(id, interactionId);

    expect(actual).toEqual({
      action: 'changeTransactionInteractionId',
      transactionId: id,
      interactionId,
    });
  });

  test('should able to return the correct changeTransactionTimestamp action', () => {
    const transactionId = 'commerce-tools-transaction-id';
    const timestamp = '2024-07-04T14:07:35+00:00';

    const actual = changeTransactionTimestamp(transactionId, timestamp);

    expect(actual).toEqual({
      action: 'changeTransactionTimestamp',
      transactionId,
      timestamp,
    });
  });

  test('should able to return the correct changeTransactionTimestamp action with default timestamp', () => {
    const transactionId = 'commerce-tools-transaction-id';

    const actual = changeTransactionTimestamp(transactionId);

    expect(actual).toEqual({
      action: 'changeTransactionTimestamp',
      transactionId,
      timestamp: mockDate,
    });
  });

  test('should able to return the correct changeTransactionState action', () => {
    const id = 'commerce-tools-transaction-id';
    const state = CTTransactionState.Success;

    const actual = changeTransactionState(id, state);

    expect(actual).toEqual({
      action: 'changeTransactionState',
      transactionId: id,
      state: state,
    });
  });

  test('should be able to return the correct setTransactionCustomType action', () => {
    const transactionId = 'trasnsactionId';
    const key = 'transactionCustomFieldKey';
    const fields = {
      reasonText: 'Cancel refund reason',
      statusText: 'Cancel refund status',
    };

    expect(setTransactionCustomType(transactionId, key, fields)).toEqual({
      action: 'setTransactionCustomType',
      type: {
        key,
      },
      fields,
      transactionId,
    });
  });

  test('should be able to return the correct removeCustomLineItem action', () => {
    const customId = 'custom-id';
    expect(removeCustomLineItem(customId)).toStrictEqual({
      action: 'removeCustomLineItem',
      customLineItemId: customId,
    });
  });

  test('should be able to return the correct addCustomLineItem action', () => {
    const name = {
      de: MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM,
      en: MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM,
    };
    const quantity = 1;
    const money = {
      centAmount: 100,
      currencyCode: 'EUR',
    };
    const slug = MOLLIE_SURCHARGE_CUSTOM_LINE_ITEM;

    expect(addCustomLineItem(name, quantity, money, slug)).toStrictEqual({
      action: 'addCustomLineItem',
      name,
      quantity,
      money,
      slug,
    });
  });

  test('should be able to return the correct setTransactionCustomField action', () => {
    const name = CustomFields.transactions.fields.surchargeCost.name;
    const surchargeInCentAmount = {
      surchargeInCentAmount: 12345,
    };
    const transactionId = 'test';

    expect(setTransactionCustomField(name, JSON.stringify(surchargeInCentAmount), transactionId)).toStrictEqual({
      action: 'setTransactionCustomField',
      name,
      value: JSON.stringify(surchargeInCentAmount),
      transactionId,
    });
  });
});
