import { defineMessages } from 'react-intl';

export default defineMessages({
  title: {
    id: 'PaymentLinkSettings.title',
    defaultMessage: 'Payment links',
  },
  description: {
    id: 'PaymentLinkSettings.description',
    defaultMessage:
      'When a payment fails, the connector creates a single-use Mollie payment link and stores it on the payment.',
  },
  fieldValidityDays: {
    id: 'PaymentLinkSettings.fieldValidityDays',
    defaultMessage: 'Link validity in days',
  },
  fieldValidityDaysInvalid: {
    id: 'PaymentLinkSettings.fieldValidityDaysInvalid',
    defaultMessage: 'Enter a whole number of at least 1.',
  },
  fieldRedirectUrl: {
    id: 'PaymentLinkSettings.fieldRedirectUrl',
    defaultMessage: 'Redirect URL after payment',
  },
  fieldRedirectUrlDescription: {
    id: 'PaymentLinkSettings.fieldRedirectUrlDescription',
    defaultMessage: 'Leave empty to show the standard Mollie page.',
  },
  fieldRedirectUrlInvalid: {
    id: 'PaymentLinkSettings.fieldRedirectUrlInvalid',
    defaultMessage: 'Enter a valid https URL.',
  },
  save: {
    id: 'PaymentLinkSettings.save',
    defaultMessage: 'Save',
  },
  saved: {
    id: 'PaymentLinkSettings.saved',
    defaultMessage: 'Payment link settings saved.',
  },
  saveFailed: {
    id: 'PaymentLinkSettings.saveFailed',
    defaultMessage: 'Payment link settings could not be saved.',
  },
});
