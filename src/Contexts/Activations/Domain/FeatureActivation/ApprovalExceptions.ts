import { Exception } from '@Architecture/Domain';

/** No approval of the caller's has that id. */
export class ApprovalNotFound extends Exception {
  constructor() {
    super({ service: 'Activations', type: 'ApprovalNotFound', message: 'No approval of yours has that id' });
  }
}

/** The person has not approved yet: the operation waits for them, on Akoste's page. */
export class ApprovalNotGranted extends Exception {
  constructor() {
    super({
      service: 'Activations',
      type: 'ApprovalNotGranted',
      message: 'The administrator has not approved this yet; they approve on Akoste’s page',
    });
  }
}

/** The approval expired: a new one is needed. */
export class ApprovalExpired extends Exception {
  constructor() {
    super({ service: 'Activations', type: 'ApprovalExpired', message: 'The approval expired' });
  }
}

/** The approval was used already: one approval runs one operation, once. */
export class ApprovalAlreadyUsed extends Exception {
  constructor() {
    super({ service: 'Activations', type: 'ApprovalAlreadyUsed', message: 'This approval was used already' });
  }
}

/** The approval binds another operation or another feature, or a feature decided on since. */
export class ApprovalMismatch extends Exception {
  /** `differs` names what is not as approved, as Accounts says (operation, intentionId, digest, arguments), when it is known. */
  constructor(differs: string[] = []) {
    super({
      service: 'Activations',
      type: 'ApprovalMismatch',
      message:
        'The approval is not for this decision: the feature changed since, or it is another one' +
        (differs.length ? ` (what differs from the approval: ${differs.join(', ')})` : ''),
      context: { differs },
    });
  }
}

/** The person refused the approval (ADR 119): nothing runs on it, ever. */
export class ApprovalRefused extends Exception {
  constructor() {
    super({ service: 'Activations', type: 'ApprovalRefused', message: 'The person refused this approval' });
  }
}

/**
 * The approval does not carry what the operation needs beyond its intention (ADR 119): an argument it requires is missing, or is not
 * of its type. A new approval is asked with them.
 */
export class ApprovalArgumentsMissing extends Exception {
  constructor(missing: string[]) {
    super({
      service: 'Activations',
      type: 'ApprovalArgumentsMissing',
      message: `The approval does not carry what the operation needs: ${missing.join(', ')}`,
      context: { missing },
    });
  }
}
