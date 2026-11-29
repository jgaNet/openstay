import { IResult, Result } from '@Architecture/Domain';

import { InvalidVerificationRefusalReason } from './ListingExceptions';

/** The reason an administrator gives when refusing a verification request, which the host reads: 1 to 500 characters (feature 106). */
export class VerificationRefusalReason {
  private constructor(readonly value: string) {}

  static create(text: unknown): IResult<VerificationRefusalReason> {
    if (typeof text !== 'string' || text.length < 1 || text.length > 500) {
      return Result.fail(new InvalidVerificationRefusalReason(typeof text === 'string' ? text.length : null));
    }
    return Result.ok(new VerificationRefusalReason(text));
  }
}
