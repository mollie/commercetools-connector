import { CTError, CTEnumErrors, CTErrorExtensionExtraInfo } from '../types/commercetools.types';

// This is based on the ErrorResponse class of mollie-api-typescript
export const getExtraInfo = ({ status, statusCode, links, title, field }: any): CTErrorExtensionExtraInfo => {
  const originalStatus = status || statusCode;
  const extraInfo = Object.assign(
    {},
    originalStatus && { originalStatusCode: originalStatus },
    links && { links },
    title && { title },
    field && { field },
  );
  return extraInfo;
};

/**
 *
 * @param error Takes extension error or ErrorResponse from mollie-api-typescript (extended from Node's Error class)
 * N.B. ErrorResponse carries Mollie's message in detail, its message is the raw error body
 * Formats error into a commercetools "Validation Failed" response.
 * Docs: https://docs.commercetools.com/api/projects/api-extensions#error
 */

export const formatErrorResponse = (error: any) => {
  const formattedError: CTError = {
    code: CTEnumErrors.General,
    message: 'Please see logs for more details',
  };
  const ctCode = error.ctCode;
  const status = error.status || error.statusCode;

  switch (status) {
    case 400:
      formattedError.code = ctCode ?? CTEnumErrors.SyntaxError;
      break;
    case 500:
      formattedError.code = CTEnumErrors.General;
      break;
    default:
      formattedError.code = CTEnumErrors.General;
      break;
  }

  formattedError.message = error.detail || error.message || 'Please see logs for more details';

  const extraInfo = getExtraInfo(error);
  if (Object.keys(extraInfo).length) formattedError.extensionExtraInfo = extraInfo;

  return {
    status: 400,
    errors: [formattedError],
  };
};
