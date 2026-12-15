[![Project Status: Active – The project has reached a stable, usable state and is being actively developed.](https://www.repostatus.org/badges/latest/active.svg)](https://www.repostatus.org/#active)
[![GitHub Actions](https://github.com/mollie/commercetools-connector/actions/workflows/build.yml/badge.svg)](https://github.com/mollie/commercetools-connector/actions/workflows/build.yml/badge.svg)
[![GitHub Actions](https://github.com/mollie/commercetools-connector/actions/workflows/audit.yml/badge.svg)](https://github.com/mollie/commercetools-connector/actions/workflows/audit.yml/badge.svg)

# 🚀 COMMERCETOOLS MOLLIE CONNECTOR 🚀

![commercetools logo](https://unpkg.com/@commercetools-frontend/assets/logos/commercetools_primary-logo_horizontal_RGB.png)

This project provides a commercetools connector integrating between the conmmercetools and Mollie PSP

- [About Mollie](#about)
- [Supported features](#supported-features)

---

## 🌟 About Mollie

At Mollie, we’re on a mission to make payments and money management effortless for every business in Europe.

We started 20 years ago when we launched a more direct, affordable way for companies to get paid. That provided an alternative to the frustrating, overpriced solutions that banks offered at the time.

## 📔 Supported features

- [Mollie hosted checkout](https://docs.mollie.com/payments/hosted-checkout) based payment methods.
  - Note: since the integration relies on the usage of Mollie checkout environment it does not need to process sensitive credit card data and thus is fully PCI DSS **compliant**.
- [Supported payment methods](#supported-payment-methods)
- Asynchronous notifications handling via [processor module](#processor-module).
- Making payments
- Cancelations
- Refunds

### Supported payment methods

The connector accepts the following Mollie method IDs in `paymentMethodInfo.method`. A method is offered only once it is activated on your Mollie profile. Currencies and countries per method are listed in the [Mollie payment methods documentation](https://docs.mollie.com/docs/payment-methods).

| Method | ID | Notes |
| --- | --- | --- |
| Alma | `alma` | |
| Apple Pay | `applepay` | |
| Bancomat Pay | `bancomatpay` | |
| Bancontact | `bancontact` | |
| Bank transfer | `banktransfer` | |
| Bizum | `bizum` | Beta at Mollie. EUR. Requires `billingAddress.phone` |
| BLIK | `blik` | |
| Credit card | `creditcard` | |
| EPS | `eps` | |
| Gift card | `giftcard` | |
| iDEAL | `ideal` | |
| in3 | `in3` | |
| KBC/CBC | `kbc` | |
| Klarna | `klarna` | |
| MB Way | `mbway` | |
| MobilePay | `mobilepay` | Beta at Mollie. DKK, EUR. `billingAddress.phone` recommended |
| Multibanco | `multibanco` | |
| Pay by Bank | `paybybank` | |
| Payconiq | `payconiq` | |
| PayPal | `paypal` | |
| Przelewy24 | `przelewy24` | |
| Riverty | `riverty` | |
| Satispay | `satispay` | |
| Swish | `swish` | SEK |
| Trustly | `trustly` | |
| TWINT | `twint` | |
| Vipps | `vipps` | Beta at Mollie. NOK. `billingAddress.phone` recommended |
| Wero | `wero` | Beta at Mollie. EUR |

Phone numbers are passed in `billingAddress.phone` of `sctm_create_payment_request`, in E.164 format, for example `+4712345678`.

## Prerequisite

1. Commercetools composable commerce account
2. [Mollie account](https://www.mollie.com/dashboard/)

## 📐 Architecture Principles

This repository contains two standalone modules that interact with commercetools and Mollie.
Complete integration requires running both of the modules.

![Payment flow](./docs/img/mollie-ct-flow.diagram.png "Payment flow")

## Processor module

The processor responsible for two disimilar tasks:

- ## Extensions

  This service will be triggered on every Payment create or update request.
  Based on the body of that request, it will make call(s) to mollie's API.

  - Follow this instruction for how to configure this service.

- ## Notifications

  This service will receive asynchronous notifications sent by Mollie.
  Through notifications, Mollie provides asynchronous payment status changes like authorized, captured, or refunded then match and update the commercetools payment status accordingly.

  - Follow this instruction for how to configure this service.

The processor sets the `User-Agent` header of every Mollie API call to `ShopmacherCommercetoolsMollieConnector/<version>` followed by the Mollie partner ID `uap/NJTCs6RvSnqbvawh`. `<version>` is the `version` in `processor/package.json`. Calls made through the Mollie Node.js client also carry the Node.js and client versions.

## 🤝 Contributing

Contributions are what make the open-source community such an amazing place to learn, inspire, and create. Any contributions you make are greatly appreciated.

## 📝 License

Distributed under the MIT License. See LICENSE for more information.

## 📞 Contact

[Mollie's support page](https://help.mollie.com/hc/en-us)

[Get in touch with us](https://www.mollie.com/de/contact/merchants)

<div align="center"> <b>Happy Coding! 🚀</b> </div>
