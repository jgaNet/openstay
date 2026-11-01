import { DomainEvent } from '@Architecture/Domain';

import { AccountRole } from '@Contexts/Accounts/Domain/Account/AccountRoles';

/** Someone signed up: an account now exists, with these roles. */
export class AccountRegisteredEvent extends DomainEvent<{ accountId: string; email: string; roles: AccountRole[] }> {}
