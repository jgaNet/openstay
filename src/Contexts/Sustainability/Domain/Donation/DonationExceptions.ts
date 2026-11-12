import { Exception } from '@Architecture/Domain';

/** An amount is a whole number of cents, at least 100 (request 80). */
export class InvalidDonationAmount extends Exception {
  constructor(amount: number) {
    super({
      service: 'Sustainability',
      type: 'InvalidDonationAmount',
      message: 'A donation is a whole number of cents, at least 100',
      context: { amount },
    });
  }
}

/** A public donation has a name of 1 to 100 characters, not only spaces (request 80). */
export class InvalidDonationName extends Exception {
  constructor(length: number) {
    super({
      service: 'Sustainability',
      type: 'InvalidDonationName',
      message: 'A public donation has a name of 1 to 100 characters, not only spaces',
      context: { length },
    });
  }
}

/** A donation can be given beside one of the donor's own bookings only: a booking that is not theirs is refused (request 80). */
export class DonationBookingNotYours extends Exception {
  constructor(bookingId: string) {
    super({
      service: 'Sustainability',
      type: 'DonationBookingNotYours',
      message: 'A donation can name only one of your own bookings',
      context: { bookingId },
    });
  }
}

/** Without a payment provider, a donation is refused (request 80). */
export class NoPaymentProvider extends Exception {
  constructor() {
    super({
      service: 'Sustainability',
      type: 'NoPaymentProvider',
      message: 'No payment provider is configured, so a donation cannot be made',
      context: {},
    });
  }
}

/** The month the donors are read of is a calendar month written YYYY-MM, with a month from 01 to 12 (request 81). */
export class InvalidDonationMonth extends Exception {
  constructor(month: unknown) {
    super({
      service: 'Sustainability',
      type: 'InvalidDonationMonth',
      message: 'A month is written YYYY-MM',
      context: { month: String(month) },
    });
  }
}
