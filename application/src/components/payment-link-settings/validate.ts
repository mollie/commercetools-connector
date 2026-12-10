import omitEmpty from 'omit-empty-es';
import { type FormikErrors } from 'formik';

export type TPaymentLinkSettingsFormValues = {
  validityDays: number | '';
  redirectUrl: string;
};

const isHttpsUrl = (value: string): boolean => {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

const validate = (
  formikValues: TPaymentLinkSettingsFormValues
): FormikErrors<TPaymentLinkSettingsFormValues> => {
  const errors = {
    validityDays: {} as { invalid?: boolean },
    redirectUrl: {} as { invalid?: boolean },
  };

  const { validityDays, redirectUrl } = formikValues;
  if (
    typeof validityDays !== 'number' ||
    !Number.isInteger(validityDays) ||
    validityDays < 1
  ) {
    errors.validityDays.invalid = true;
  }
  if (redirectUrl && !isHttpsUrl(redirectUrl)) {
    errors.redirectUrl.invalid = true;
  }

  return omitEmpty(errors);
};

export default validate;
