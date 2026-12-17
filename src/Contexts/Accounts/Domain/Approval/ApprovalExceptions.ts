import { Exception } from '@Architecture/Domain';

/** Only the account an approval was requested for grants it or uses it. */
export class NotYourApproval extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'NotYourApproval',
      message: 'Only the account the approval is for may act on it',
    });
  }
}

/** The intention the approval binds to has expired: nothing is approved or used after its expiry. */
export class ApprovalExpired extends Exception {
  constructor(expiresAt: string) {
    super({
      service: 'Accounts',
      type: 'ApprovalExpired',
      message: 'The approval expired with the intention it was bound to',
      context: { expiresAt },
    });
  }
}

/** The approval was granted already: granting is said once. */
export class ApprovalAlreadyGranted extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'ApprovalAlreadyGranted', message: 'This approval was granted already' });
  }
}

/** The person has not granted the approval yet: the operation waits for them. */
export class ApprovalNotGranted extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'ApprovalNotGranted', message: 'The person has not granted this approval yet' });
  }
}

/** The approval was used already: an approval runs one operation, once. */
export class ApprovalAlreadyUsed extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'ApprovalAlreadyUsed', message: 'This approval was used already' });
  }
}

/** The operation or the intention is not the one approved: the price or the conditions changed, or another thing is asked for. */
export class ApprovalMismatch extends Exception {
  /**
   * `differs` names what is not as approved, by the names request_approval takes them under (operation, intentionId, digest,
   * arguments), so that whoever asked knows what to read again before asking anew.
   */
  constructor(differs: string[] = []) {
    super({
      service: 'Accounts',
      type: 'ApprovalMismatch',
      message: `What is asked for is not what was approved: the intention changed since, or it is another one${whatDiffers(differs)}`,
      context: { differs },
    });
  }
}

/** The end of a mismatch's message: what differs from the approval, when it is known. */
function whatDiffers(differs: string[]): string {
  return differs.length ? ` (what differs from the approval: ${differs.join(', ')})` : '';
}

/** The expiry asked for is not a time: an approval is bound to an intention that ends at a moment. */
export class InvalidApprovalExpiry extends Exception {
  constructor(expiresAt: string) {
    super({
      service: 'Accounts',
      type: 'InvalidApprovalExpiry',
      message: 'The expiry of an approval is a time, in ISO 8601',
      context: { expiresAt },
    });
  }
}

/** The person refused the approval (ADR 119): nothing runs on it, ever, and it is neither granted nor tried again. */
export class ApprovalRefused extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'ApprovalRefused', message: 'The person refused this approval' });
  }
}

/** The approval does not carry what Accounts' operation needs to run on it (ADR 158): acting as an account needs its reason. */
export class ApprovalArgumentsMissing extends Exception {
  constructor(missing: string[]) {
    super({
      service: 'Accounts',
      type: 'ApprovalArgumentsMissing',
      message: `The approval does not carry what the operation needs: ${missing.join(', ')}`,
      context: { missing },
    });
  }
}
