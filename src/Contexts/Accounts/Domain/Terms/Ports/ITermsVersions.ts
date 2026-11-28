import { IResult } from '@Architecture/Domain';

import { TermsVersion } from '@Contexts/Accounts/Domain/Terms/TermsVersion';

/** The versions of the terms as aggregates: loaded and saved whole. It answers the facts a publication and an acceptance need. */
export interface ITermsVersions {
  findByVersion(version: string): Promise<TermsVersion | null>;
  /** The version published last, or null while none is published (request 98). */
  findCurrent(): Promise<TermsVersion | null>;
  save(terms: TermsVersion): Promise<IResult<undefined>>;
}
