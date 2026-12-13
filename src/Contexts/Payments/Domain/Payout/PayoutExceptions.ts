import { Exception } from '@Architecture/Domain';

/** What a host is paid is a whole number of cents, above zero. */
export class InvalidPayoutAmount extends Exception {
  constructor(amount: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidPayoutAmount',
      message: 'A payout is for a whole number of cents, above zero',
      context: { amount: String(amount) },
    });
  }
}

/** The provider must answer the payout it made as the one Port Ouvert asked for: the account, the amount and the booking. */
export class InvalidProviderPayout extends Exception {
  constructor(reason: string) {
    super({
      service: 'Payments',
      type: 'InvalidProviderPayout',
      message: 'The provider answered a payout that is not the one asked for',
      context: { reason },
    });
  }
}

/** A payout pays one booking or several, each given once (ADR 49): an empty list, or a booking given twice, is refused. */
export class InvalidPayoutBookings extends Exception {
  constructor(bookingIds: unknown[]) {
    super({
      service: 'Payments',
      type: 'InvalidPayoutBookings',
      message: 'A payout pays at least one booking, each given once',
      context: { bookingIds: bookingIds.map(String) },
    });
  }
}
