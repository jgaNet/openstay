import { IResult } from '@Architecture/Domain';

import { AccountLink } from '@Contexts/Accounts/Domain/AccountLink/AccountLink';

/** The links as aggregates: loaded and saved whole. It answers the one fact linking needs from the collection: whether the subject is linked already. */
export interface IAccountLinks {
  findById(id: string): Promise<AccountLink | null>;
  /** The standing link of this subject from this issuer, or null when there is none (a removed one does not count). */
  findStanding(issuer: string, subject: string): Promise<AccountLink | null>;
  save(link: AccountLink): Promise<IResult<undefined>>;
}
