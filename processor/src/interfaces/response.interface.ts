import { UpdateAction } from '@commercetools/platform-sdk';

export interface ResponseInterfaceSuccess {
  actions: Array<UpdateAction>;
}

export interface ResponseInterfaceError {
  errors: Array<unknown>;
}
