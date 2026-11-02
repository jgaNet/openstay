import { Exception } from '@Architecture/Domain';

const SERVICE = 'Payments';

/** Only a host is paid, so only a host has a payout account. */
export class NotAHost extends Exception {
  constructor() {
    super({
      service: SERVICE,
      type: 'NotAHost',
      message: 'Only a host has a payout account',
      context: {},
    });
  }
}

/** The payment provider is not configured, or did not answer: what needs it is refused. */
export class PaymentProviderUnavailable extends Exception {
  constructor(reason: string) {
    super({
      service: SERVICE,
      type: 'PaymentProviderUnavailable',
      message: 'The payment provider is not available',
      context: { reason },
    });
  }
}
