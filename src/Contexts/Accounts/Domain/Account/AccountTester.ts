import { DomainEvent, Exception } from '@Architecture/Domain';

/**
 * An account was marked as a test account (ADR 212): as a traveller it finds and books the test listings, and only those; as a host,
 * every listing it has and will have is a test listing, which only test accounts find, read and book, and which no card pays. `by`
 * is the administrator, or the configuration (TESTER_EMAILS), `at` when it was decided, as an ISO-8601 string.
 */
export class AccountMarkedAsTesterEvent extends DomainEvent<{ accountId: string; by: string; at: string }> {}

/** The test mark of an account was removed: it is an ordinary account again, and its listings are everyone's. `by` and `at` as above. */
export class AccountUnmarkedAsTesterEvent extends DomainEvent<{ accountId: string; by: string; at: string }> {}

export class AccountIsTester extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'AccountIsTester', message: 'The account is a test account already' });
  }
}

export class AccountNotTester extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'AccountNotTester', message: 'The account is not a test account' });
  }
}
