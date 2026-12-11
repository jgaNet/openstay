import { IResult } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account/Account';

/**
 * The accounts as aggregates: loaded and saved whole. It answers the facts the collection holds for a rule: whether an email is
 * used, for a sign-up, and which open accounts with a verified email have no welcome stamp yet, for the start that stamps them (ADR 145).
 */
export interface IAccounts {
  findByEmail(email: Email): Promise<Account | null>;
  findById(id: string): Promise<Account | null>;
  findIdsNotWelcomed(): Promise<string[]>;
  save(account: Account): Promise<IResult<undefined>>;
}
