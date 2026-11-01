import { IResult } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account/Account';

export interface IAccountRepository {
  /** The account, or null when no account has this id. */
  findById(id: string): Promise<Account | null>;
  /** The account with this email, whatever its case (emails are kept lower-cased), or null. */
  findByEmail(email: Email): Promise<Account | null>;
  /** Stores version + 1; refuses an account no longer at the stored version (ConcurrencyConflictException). */
  save(account: Account): Promise<IResult<void>>;
}
