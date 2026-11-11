import { IResult } from '@Architecture/Domain';

import { AccountWatch } from '@Contexts/Moderation/Domain/AccountWatch/AccountWatch';

/** The watches in storage: one per account that cancelled as a traveller or started a conversation. */
export interface IAccountWatchRepository {
  findByAccount(accountId: string): Promise<AccountWatch | null>;
  /** Saves at the version the watch was read at; a watch saved since is refused with a ConcurrencyConflictException. */
  save(watch: AccountWatch): Promise<IResult<undefined>>;
}
