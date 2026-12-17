import { IResult } from '@Architecture/Domain';

import { TermsVersion } from '@Contexts/Accounts/Domain/Terms/TermsVersion';

/** The versions of the terms as aggregates: loaded and saved whole. It answers the facts a publication and an acceptance need. */
export interface ITermsVersions {
  findByVersion(version: string): Promise<TermsVersion | null>;
  /** The version in force at `at` (the one that took effect last, of two at the same instant the one published last), or null. */
  findInForce(at: Date): Promise<TermsVersion | null>;
  /** The next version announced after `at` (the first to take effect after it), or null (terms, article 4.2). */
  findUpcoming(at: Date): Promise<TermsVersion | null>;
  save(terms: TermsVersion): Promise<IResult<undefined>>;
}
