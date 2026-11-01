import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { WeakPassword } from '@Contexts/Accounts/Domain/AccountExceptions';

/**
 * A password as the person chose it, checked against the rule before anything stores it. The account
 * never holds this value: it holds the hash the password hasher made of it.
 */
export class Password extends ValueObject<string> {
  static readonly MIN_LENGTH = 8;

  static create(raw: string): IResult<Password> {
    if (raw.length < Password.MIN_LENGTH) return Result.fail(new WeakPassword());
    return Result.ok(new Password(raw));
  }

  private constructor(value: string) {
    super(value);
  }
}
