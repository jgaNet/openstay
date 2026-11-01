import { Id, IResult } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account/Account';

/** Loads and saves accounts, and answers the one fact a registration needs about the collection. */
export interface IAccountRepository {
  findById(id: Id): Promise<Account | undefined>;
  /** The account that uses this email, whatever its case; undefined when none does. */
  findByEmail(email: Email): Promise<Account | undefined>;
  /**
   * Stores the account at its version + 1. A stale version is a ConcurrencyConflict, and an email a
   * stored account already uses is an EmailAlreadyUsed: both are failed results, never thrown.
   */
  save(account: Account): Promise<IResult<unknown>>;
}
