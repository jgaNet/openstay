import { Exception } from '@Architecture/Domain';

/** Payouts are paused already: pausing them again is refused. */
export class PayoutsAlreadyPaused extends Exception {
  constructor() {
    super({ service: 'Payments', type: 'PayoutsAlreadyPaused', message: 'Payouts are already paused' });
  }
}

/** Payouts are not paused: there is nothing to resume. */
export class PayoutsNotPaused extends Exception {
  constructor() {
    super({ service: 'Payments', type: 'PayoutsNotPaused', message: 'Payouts are not paused' });
  }
}

/** The reason for a pause is text of 1 to 500 characters. */
export class InvalidPauseReason extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidPauseReason',
      message: 'The reason for pausing payouts is 1 to 500 characters',
    });
  }
}
