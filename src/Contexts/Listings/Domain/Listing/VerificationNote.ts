import { IResult, Result } from '@Architecture/Domain';

import { InvalidVerificationNote } from './ListingExceptions';

/** The note an administrator gives when verifying a listing: what was checked, in 1 to 500 characters. */
export class VerificationNote {
  private constructor(readonly value: string) {}

  static create(text: unknown): IResult<VerificationNote> {
    if (typeof text !== 'string' || text.length < 1 || text.length > 500) {
      return Result.fail(new InvalidVerificationNote(typeof text === 'string' ? text.length : null));
    }
    return Result.ok(new VerificationNote(text));
  }
}
