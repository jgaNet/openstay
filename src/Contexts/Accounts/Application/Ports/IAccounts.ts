import { IResult } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account/Account';

/** The accounts as aggregates: loaded and saved whole. It answers the one fact a sign-up needs from the collection. */
export interface IAccounts {
  findByEmail(email: Email): Promise<Account | null>;
  findById(id: string): Promise<Account | null>;
  save(account: Account): Promise<IResult<undefined>>;
}
