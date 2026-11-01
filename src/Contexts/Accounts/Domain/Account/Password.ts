import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { PasswordTooShort } from '@Contexts/Accounts/Domain/Account/AccountExceptions';

/**
 * A password as it was typed, once it is long enough. It is never stored: the account keeps
 * what a hasher made of it (Application/Ports/IPasswordHasher), and this is what is handed to it.
 */
export class Password extends ValueObject<string> {
  static readonly MIN_LENGTH = 8;

  private constructor(password: string) {
    super(password);
  }

  static create(raw: string): IResult<Password> {
    if ([...raw].length < Password.MIN_LENGTH) return Result.fail(new PasswordTooShort(Password.MIN_LENGTH));
    return Result.ok(new Password(raw));
  }
}
