import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account';

/** The accounts, as the write side needs them: whole aggregates, and the fact about the collection that a rule asks. */
export interface IAccounts {
  save(account: Account): Promise<void>;
  findByEmail(email: Email): Promise<Account | null>;
}
