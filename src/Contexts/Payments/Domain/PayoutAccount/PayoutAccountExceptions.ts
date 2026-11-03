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

/** A payout schedule is `daily` or `weekly`. */
export class InvalidPayoutSchedule extends Exception {
  constructor(schedule: string) {
    super({
      service: SERVICE,
      type: 'InvalidPayoutSchedule',
      message: 'The payout schedule is daily or weekly',
      context: { schedule },
    });
  }
}

/** A weekly schedule names a weekday, monday to sunday. */
export class InvalidPayoutWeekday extends Exception {
  constructor(weekday: string | null) {
    super({
      service: SERVICE,
      type: 'InvalidPayoutWeekday',
      message: 'A weekly payout schedule names a weekday, monday to sunday',
      context: { weekday },
    });
  }
}

/** A schedule is kept on the payout account: a host with none opens one first. */
export class NoPayoutAccount extends Exception {
  constructor() {
    super({
      service: SERVICE,
      type: 'NoPayoutAccount',
      message: 'Open a payout account before choosing a payout schedule',
      context: {},
    });
  }
}
