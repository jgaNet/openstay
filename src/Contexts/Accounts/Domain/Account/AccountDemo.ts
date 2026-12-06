import { DomainEvent, Exception } from '@Architecture/Domain';

/**
 * An administrator marked a host's account as a demo account: every listing of the host, those it has and those it will have, is an
 * example — found and read as any other, and quoted, held or booked by nobody. `by` is the administrator, `at` when it decided, as
 * an ISO-8601 string.
 */
export class AccountMarkedAsDemoEvent extends DomainEvent<{ accountId: string; by: string; at: string }> {}

/** An administrator removed the demo mark of an account: its listings are quoted, held and booked again. `by` and `at` as above. */
export class AccountUnmarkedAsDemoEvent extends DomainEvent<{ accountId: string; by: string; at: string }> {}

export class AccountIsDemo extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'AccountIsDemo', message: 'The account is a demo account already' });
  }
}

export class AccountNotDemo extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'AccountNotDemo', message: 'The account is not a demo account' });
  }
}
