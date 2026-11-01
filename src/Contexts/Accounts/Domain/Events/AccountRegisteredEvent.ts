import { DomainEvent } from '@Architecture/Domain';

export interface AccountRegisteredPayload {
  accountId: string;
  email: string;
  roles: string[];
}

/** An account was created: recorded by the Account aggregate, published once the creation is durable. */
export class AccountRegisteredEvent extends DomainEvent<AccountRegisteredPayload> {}
