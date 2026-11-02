import { Exception } from '@Architecture/Domain';

export class NotAHost extends Exception {
  constructor() {
    super({ service: 'Payments', type: 'NotAHost', message: 'Only a host has a payout account' });
  }
}

export class PaymentProviderUnavailable extends Exception {
  constructor(message = 'The payment provider is not available') {
    super({ service: 'Payments', type: 'PaymentProviderUnavailable', message });
  }
}

export class InvalidProviderAccount extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidProviderAccount',
      message: 'The provider gave an account without an id, an onboarding url or a known status',
    });
  }
}

export class UnknownAccountStatus extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'UnknownAccountStatus',
      message: 'An account is pending, enabled or disabled',
    });
  }
}
