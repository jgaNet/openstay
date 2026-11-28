import { Exception } from '@Architecture/Domain';

/** Without `PAYMENT_PROVIDER_URL` there is no provider: whatever needs one is refused, and nothing else is. */
export class PaymentProviderNotConfigured extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'PaymentProviderNotConfigured',
      message: 'No payment provider is configured on this server',
    });
  }
}

/** The provider refused the request, or did not answer one that can be read; the request may be made again. */
export class PaymentProviderUnavailable extends Exception {
  constructor(reason: string) {
    super({
      service: 'Payments',
      type: 'PaymentProviderUnavailable',
      message: 'The payment provider did not complete the request; try again',
      context: { reason },
    });
  }
}
