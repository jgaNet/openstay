import { DomainEvent, Exception } from '@Architecture/Domain';

/**
 * An administrator suspended an account: it signs in no more, and its tokens are refused (request 66). `by` is the administrator,
 * `at` when it decided, as an ISO-8601 string: the audit log keeps both (request 67).
 */
export class AccountSuspendedEvent extends DomainEvent<{ accountId: string; reason: string; by: string; at: string }> {}

/**
 * An administrator reinstated a suspended account: it signs in again, with a new token (request 66). `by` and `at` as for a
 * suspension (request 67).
 */
export class AccountReinstatedEvent extends DomainEvent<{ accountId: string; note: string; by: string; at: string }> {}

/** A reason or a note is 1 to 500 characters, not counting a blank one: the domain says so, the transport only the shape. */
export function isAdministrativeText(text: string): boolean {
  const length = [...text.trim()].length;
  return length >= 1 && length <= 500;
}

export class ReasonLength extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'ReasonLength', message: 'The reason has 1 to 500 characters' });
  }
}

export class NoteLength extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'NoteLength', message: 'The note has 1 to 500 characters' });
  }
}

export class AccountIsSuspended extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'AccountIsSuspended', message: 'The account is suspended already' });
  }
}

export class AccountNotSuspended extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'AccountNotSuspended', message: 'The account is not suspended' });
  }
}

export class CannotSuspendOwnAccount extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'CannotSuspendOwnAccount',
      message: 'An administrator cannot suspend their own account',
    });
  }
}
