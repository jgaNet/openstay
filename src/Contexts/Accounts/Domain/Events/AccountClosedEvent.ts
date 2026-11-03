import { DomainEvent } from '@Architecture/Domain';

export interface AccountClosedPayload {
  accountId: string;
}

/** An account closed itself: recorded by the Account aggregate, published once the removal is durable (feature 50, ADR 54). */
export class AccountClosedEvent extends DomainEvent<AccountClosedPayload> {}
