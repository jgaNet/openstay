import { IResult, Result } from '@Architecture/Domain';

import { TermsNotAccepted } from './TermsExceptions';

/** The terms in force and the version the caller accepted, each or null (request 98). Accounts' fact, read through a port. */
export interface TermsStanding {
  current: string | null;
  accepted: string | null;
}

/** Publishing needs the caller to have accepted the terms in force, while there are any (request 98). A listing already published stays so. */
export function acceptedTerms({ current, accepted }: TermsStanding): IResult<undefined> {
  if (current === null || accepted === current) return Result.ok();
  return Result.fail(new TermsNotAccepted(current));
}
