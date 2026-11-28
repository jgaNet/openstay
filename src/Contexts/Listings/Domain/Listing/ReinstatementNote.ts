import { IResult, Result } from '@Architecture/Domain';

import { InvalidReinstatementNote } from './ListingExceptions';

/** The note an administrator gives when reinstating a listing: it says why, in 1 to 500 characters. */
export class ReinstatementNote {
  private constructor(readonly value: string) {}

  static create(text: unknown): IResult<ReinstatementNote> {
    if (typeof text !== 'string' || text.length < 1 || text.length > 500) {
      return Result.fail(new InvalidReinstatementNote(typeof text === 'string' ? text.length : null));
    }
    return Result.ok(new ReinstatementNote(text));
  }
}
