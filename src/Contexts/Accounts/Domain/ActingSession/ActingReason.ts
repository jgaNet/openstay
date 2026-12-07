import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidActingReason } from './ActingSessionExceptions';

/** Why an administrator acts as an account, as they gave it: 10 to 500 characters once trimmed (ADR 125). */
export class ActingReason extends ValueObject<string> {
  static readonly MIN_LENGTH = 10;
  static readonly MAX_LENGTH = 500;

  private constructor(reason: string) {
    super(reason);
  }

  static create(raw: unknown): IResult<ActingReason> {
    const reason = typeof raw === 'string' ? raw.trim() : '';
    const length = [...reason].length;
    if (length < ActingReason.MIN_LENGTH || length > ActingReason.MAX_LENGTH) {
      return Result.fail(new InvalidActingReason(raw));
    }
    return Result.ok(new ActingReason(reason));
  }
}
