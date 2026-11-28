import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { PasswordTooShort } from './AccountExceptions';

/** A password as given, checked for the one rule the domain keeps: at least 8 characters. Never stored as it is. */
export class Password extends ValueObject<string> {
  static readonly MIN_LENGTH = 8;

  static create(raw: string): IResult<Password> {
    if (typeof raw !== 'string' || [...raw].length < Password.MIN_LENGTH) {
      return Result.fail(new PasswordTooShort());
    }
    return Result.ok(new Password(raw));
  }

  private constructor(password: string) {
    super(password);
  }
}
