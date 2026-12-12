import { Exception } from '@Architecture/Domain';

/** Only the traveller of the booking asks for the deposit to be held again (the event-venues storm). */
export class NotTheDepositTraveller extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'NotTheDepositTraveller',
      message: 'Only the traveller of the booking asks for its deposit to be held again',
      context: {},
    });
  }
}

/** A deposit is held again, or waived, only once its hold failed (the event-venues storm). */
export class DepositHoldNotFailed extends Exception {
  constructor(status: string) {
    super({
      service: 'Payments',
      type: 'DepositHoldNotFailed',
      message: 'The deposit is held again, or waived, only once its hold failed',
      context: { status },
    });
  }
}

/** A deposit is asked for again with a card the provider verified (the event-venues storm). */
export class NoVerifiedCard extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'NoVerifiedCard',
      message: 'The deposit is held on a card the provider verified: have one verified first',
      context: {},
    });
  }
}
