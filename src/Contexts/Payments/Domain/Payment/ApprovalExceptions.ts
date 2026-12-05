import { Exception } from '@Architecture/Domain';

/** No approval of the caller's has that id. */
export class ApprovalNotFound extends Exception {
  constructor() {
    super({ service: 'Payments', type: 'ApprovalNotFound', message: 'No approval of yours has that id' });
  }
}

/** The person has not approved yet: the operation waits for them, on OpenStay's page. */
export class ApprovalNotGranted extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'ApprovalNotGranted',
      message: 'The person has not approved this yet; they approve on OpenStay’s page',
    });
  }
}

/** The approval expired: a new preview, and a new approval, are needed. */
export class ApprovalExpired extends Exception {
  constructor() {
    super({ service: 'Payments', type: 'ApprovalExpired', message: 'The approval expired' });
  }
}

/** The approval was used already: one approval runs one refund, once. */
export class ApprovalAlreadyUsed extends Exception {
  constructor() {
    super({ service: 'Payments', type: 'ApprovalAlreadyUsed', message: 'This approval was used already' });
  }
}

/** The approval binds another refund: another amount, another booking, or a payment whose refundable part changed since. */
export class ApprovalMismatch extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'ApprovalMismatch',
      message:
        'The approval is not for this refund: the amount or what was refundable changed since, or it is another one',
    });
  }
}
