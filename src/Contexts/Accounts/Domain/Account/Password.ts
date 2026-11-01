import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { PasswordTooShort } from '@Contexts/Accounts/Domain/Account/AccountExceptions';

/**
 * A password as the person typed it, once it is allowed: at least eight characters. It is only
 * ever hashed (by the application's PasswordHasher port) and never stored as it was given.
 */
export class Password extends ValueObject<string> {
  static readonly MIN_LENGTH = 8;

  private constructor(password: string) {
    super(password);
  }

  static create(raw: string): IResult<Password> {
    if (raw.length < Password.MIN_LENGTH) {
      return Result.fail(new PasswordTooShort({ minimum: Password.MIN_LENGTH }));
    }
    return Result.ok(new Password(raw));
  }
}
