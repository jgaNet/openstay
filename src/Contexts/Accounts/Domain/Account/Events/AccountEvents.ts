import { DomainEvent } from '@Architecture/Domain';

/** An account was registered: the fact, with the minimum a subscriber needs to know whom it concerns. */
export class AccountRegisteredEvent extends DomainEvent<{ accountId: string; email: string; roles: string[] }> {}
