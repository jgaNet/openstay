import { DomainEvent } from '@Architecture/Domain';

import { AccountRole } from './AccountRoles';

/** A person signed up: the fact the Account aggregate records when it is registered. */
export class AccountRegisteredEvent extends DomainEvent<{ accountId: string; email: string; roles: AccountRole[] }> {}
