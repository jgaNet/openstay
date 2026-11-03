import { IResult } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account';

/** The accounts, as the write side needs them: whole aggregates, and the fact about the collection that a rule asks. */
export interface IAccounts {
  load(id: string): Promise<Account | null>;
  save(account: Account): Promise<void>;
  /** Removes a closed account, at the version it was read at: a newer version is refused (ADR 54). */
  remove(account: Account): Promise<IResult<unknown>>;
  findByEmail(email: Email): Promise<Account | null>;
}
