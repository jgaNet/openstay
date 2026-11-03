import { DomainEvent } from '@Architecture/Domain';

/** An account was registered: the fact, with the minimum a subscriber needs to know whom it concerns. */
export class AccountRegisteredEvent extends DomainEvent<{ accountId: string; email: string; roles: string[] }> {}

/** An account closed itself: its email and password are gone, and it can no longer sign in (docs/adr/0051). */
export class AccountClosedEvent extends DomainEvent<{ accountId: string }> {}
