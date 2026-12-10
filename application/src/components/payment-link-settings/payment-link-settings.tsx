import { useMemo } from 'react';
import { useIntl } from 'react-intl';
import { useFormik } from 'formik';
import Spacings from '@commercetools-uikit/spacings';
import Text from '@commercetools-uikit/text';
import NumberField from '@commercetools-uikit/number-field';
import TextField from '@commercetools-uikit/text-field';
import PrimaryButton from '@commercetools-uikit/primary-button';
import { ContentNotification } from '@commercetools-uikit/notifications';
import {
  useDataTableSortingState,
  usePaginationState,
} from '@commercetools-uikit/hooks';
import { useShowNotification } from '@commercetools-frontend/actions-global';
import { DOMAINS } from '@commercetools-frontend/constants';
import { useIsAuthorized } from '@commercetools-frontend/permissions';
import {
  useCustomObjectsFetcher,
  useCustomObjectDetailsUpdater,
} from '../../hooks/use-custom-objects-connector';
import {
  PAYMENT_LINK_SETTINGS_KEY,
  PERMISSIONS,
  SETTINGS_CONTAINER_NAME,
} from '../../constants';
import { getErrorMessage } from '../../helpers';
import messages from './messages';
import validate, { TPaymentLinkSettingsFormValues } from './validate';

const DEFAULT_VALUES: TPaymentLinkSettingsFormValues = {
  validityDays: 30,
  redirectUrl: '',
};

const toStoredValue = ({
  validityDays,
  redirectUrl,
}: TPaymentLinkSettingsFormValues): string =>
  JSON.stringify({ validityDays, ...(redirectUrl && { redirectUrl }) });

const PaymentLinkSettings = () => {
  const intl = useIntl();
  const showNotification = useShowNotification();
  const customObjectUpdater = useCustomObjectDetailsUpdater();
  const canManage = useIsAuthorized({
    demandedPermissions: [PERMISSIONS.Manage],
  });
  const { page, perPage } = usePaginationState();
  const tableSorting = useDataTableSortingState({ key: 'key', order: 'asc' });
  const { customObjectsPaginatedResult, error, loading } =
    useCustomObjectsFetcher({
      page,
      perPage,
      tableSorting,
      container: SETTINGS_CONTAINER_NAME,
    });

  const savedSettings = customObjectsPaginatedResult?.results.find(
    (object) => object.key === PAYMENT_LINK_SETTINGS_KEY
  )?.value;
  const initialValues = useMemo(
    () => ({ ...DEFAULT_VALUES, ...savedSettings }),
    [savedSettings]
  );

  const formik = useFormik<TPaymentLinkSettingsFormValues>({
    initialValues,
    validate,
    enableReinitialize: true,
    onSubmit: async (values) => {
      try {
        await customObjectUpdater.execute({
          container: SETTINGS_CONTAINER_NAME,
          key: PAYMENT_LINK_SETTINGS_KEY,
          value: toStoredValue(values),
        });
        showNotification({
          kind: 'success',
          domain: DOMAINS.SIDE,
          text: intl.formatMessage(messages.saved),
        });
      } catch {
        showNotification({
          kind: 'error',
          domain: DOMAINS.SIDE,
          text: intl.formatMessage(messages.saveFailed),
        });
      }
    },
  });

  if (error) {
    return (
      <ContentNotification type="error">
        <Text.Body>{getErrorMessage(error)}</Text.Body>
      </ContentNotification>
    );
  }

  if (loading) {
    return null;
  }

  return (
    <Spacings.Stack scale="m">
      <Text.Subheadline as="h4" intlMessage={messages.title} />
      <Text.Detail intlMessage={messages.description} />
      <NumberField
        name="validityDays"
        title={intl.formatMessage(messages.fieldValidityDays)}
        value={formik.values.validityDays}
        errors={
          NumberField.toFieldErrors<TPaymentLinkSettingsFormValues>(
            formik.errors
          ).validityDays
        }
        touched={Boolean(formik.touched.validityDays)}
        onChange={formik.handleChange}
        onBlur={formik.handleBlur}
        isDisabled={!canManage}
        horizontalConstraint={6}
        renderError={() => (
          <span data-testid="payment-link-validity-days-error">
            {intl.formatMessage(messages.fieldValidityDaysInvalid)}
          </span>
        )}
        data-testid="payment-link-validity-days-input"
      />
      <TextField
        name="redirectUrl"
        title={intl.formatMessage(messages.fieldRedirectUrl)}
        description={intl.formatMessage(messages.fieldRedirectUrlDescription)}
        value={formik.values.redirectUrl}
        errors={
          TextField.toFieldErrors<TPaymentLinkSettingsFormValues>(formik.errors)
            .redirectUrl
        }
        touched={Boolean(formik.touched.redirectUrl)}
        onChange={formik.handleChange}
        onBlur={formik.handleBlur}
        isDisabled={!canManage}
        horizontalConstraint={13}
        renderError={() => (
          <span data-testid="payment-link-redirect-url-error">
            {intl.formatMessage(messages.fieldRedirectUrlInvalid)}
          </span>
        )}
        data-testid="payment-link-redirect-url-input"
      />
      {canManage && (
        <div>
          <PrimaryButton
            label={intl.formatMessage(messages.save)}
            onClick={() => formik.handleSubmit()}
            isDisabled={formik.isSubmitting}
            data-testid="payment-link-settings-save"
          />
        </div>
      )}
    </Spacings.Stack>
  );
};

PaymentLinkSettings.displayName = 'PaymentLinkSettings';

export default PaymentLinkSettings;
