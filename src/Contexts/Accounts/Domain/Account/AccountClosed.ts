import { DomainEvent } from '@Architecture/Domain';

/** An account closed itself: its email and password are gone, and it signs in no more (request 50). */
export class AccountClosedEvent extends DomainEvent<{ accountId: string }> {}
