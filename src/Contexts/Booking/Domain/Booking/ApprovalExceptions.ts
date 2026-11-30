import { Exception } from '@Architecture/Domain';

/** No approval of the caller's has that id. */
export class ApprovalNotFound extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'ApprovalNotFound', message: 'No approval of yours has that id' });
  }
}

/** The person has not approved yet: the operation waits for them, on OpenStay's page. */
export class ApprovalNotGranted extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'ApprovalNotGranted',
      message: 'The person has not approved this yet; they approve on OpenStay’s page',
    });
  }
}

/** The approval expired with the quote it was bound to: a new quote, and a new approval, are needed. */
export class ApprovalExpired extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'ApprovalExpired',
      message: 'The approval expired with the quote it was bound to',
    });
  }
}

/** The approval was used already: one approval runs one operation, once. */
export class ApprovalAlreadyUsed extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'ApprovalAlreadyUsed', message: 'This approval was used already' });
  }
}

/** The approval binds another operation or another quote: the price or the conditions changed since, or it is another one. */
export class ApprovalMismatch extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'ApprovalMismatch',
      message: 'The approval is not for this booking: the quote changed since, or it is another one',
    });
  }
}
