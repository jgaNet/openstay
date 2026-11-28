import { IResult, Result } from '@Architecture/Domain';

import { TermsNotAccepted } from './TermsExceptions';

/** The terms in force and the version the traveller accepted, each or null (request 98). Accounts' fact, read through a port. */
export interface TermsStanding {
  current: string | null;
  accepted: string | null;
}

/**
 * The version of the terms a booking is made under (request 98): none while no version is published; otherwise the traveller must have
 * accepted the current one, and the booking keeps it. A booking keeps that version whatever is published afterwards.
 */
export function termsOfBooking({ current, accepted }: TermsStanding): IResult<string | null> {
  if (current === null) return Result.ok(null);
  if (accepted !== current) return Result.fail(new TermsNotAccepted(current));
  return Result.ok(current);
}
