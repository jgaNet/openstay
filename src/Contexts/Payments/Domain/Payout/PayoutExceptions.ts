import { Exception } from '@Architecture/Domain';

export class InvalidPayout extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidPayout',
      message: 'A payout is for a booking, a host and a whole amount of cents of at least one',
    });
  }
}

export class InvalidProviderPayout extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidProviderPayout',
      message: 'The provider gave a payout without an id, for another amount, or not pending',
    });
  }
}
