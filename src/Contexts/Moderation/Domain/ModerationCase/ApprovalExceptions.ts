import { Exception } from '@Architecture/Domain';

/** No approval of the caller's has that id. */
export class ApprovalNotFound extends Exception {
  constructor() {
    super({ service: 'Moderation', type: 'ApprovalNotFound', message: 'No approval of yours has that id' });
  }
}

/** The person has not approved yet: the operation waits for them, on OpenStay's page. */
export class ApprovalNotGranted extends Exception {
  constructor() {
    super({
      service: 'Moderation',
      type: 'ApprovalNotGranted',
      message: 'The administrator has not approved this yet; they approve on OpenStay’s page',
    });
  }
}

/** The approval expired: a new one is needed. */
export class ApprovalExpired extends Exception {
  constructor() {
    super({ service: 'Moderation', type: 'ApprovalExpired', message: 'The approval expired' });
  }
}

/** The approval was used already: one approval runs one operation, once. */
export class ApprovalAlreadyUsed extends Exception {
  constructor() {
    super({ service: 'Moderation', type: 'ApprovalAlreadyUsed', message: 'This approval was used already' });
  }
}

/** The approval binds another operation or another report, or a report closed or changed since. */
export class ApprovalMismatch extends Exception {
  constructor() {
    super({
      service: 'Moderation',
      type: 'ApprovalMismatch',
      message: 'The approval is not for this decision: the report changed since, or it is another one',
    });
  }
}
