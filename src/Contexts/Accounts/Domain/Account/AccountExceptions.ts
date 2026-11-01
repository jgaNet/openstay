import { Exception } from '@Architecture/Domain';

type AccountRule =
  'PasswordTooShort' | 'NoRole' | 'UnknownRole' | 'EmailAlreadyUsed' | 'InvalidCredentials' | 'InvalidPasswordHash';

/** Every refusal of the Account aggregate, one `type` per rule. */
export class AccountException extends Exception {
  constructor(type: AccountRule, message: string, context?: unknown) {
    super({ service: 'Accounts', type, message, context });
  }
}

export class PasswordTooShort extends AccountException {
  constructor(minimum: number) {
    super('PasswordTooShort', `A password has at least ${minimum} characters`, { minimum });
  }
}

export class NoRole extends AccountException {
  constructor() {
    super('NoRole', 'An account has at least one role');
  }
}

export class UnknownRole extends AccountException {
  constructor(role: unknown) {
    super('UnknownRole', 'A role is traveller or host', { role });
  }
}

export class EmailAlreadyUsed extends AccountException {
  constructor(email: string) {
    super('EmailAlreadyUsed', 'This email is already used by an account', { email });
  }
}

/** The same answer for an unknown email and a wrong password: nobody learns which emails have accounts. */
export class InvalidCredentials extends AccountException {
  constructor() {
    super('InvalidCredentials', 'Wrong email or password');
  }
}

export class InvalidPasswordHash extends AccountException {
  constructor() {
    super('InvalidPasswordHash', 'A password hash is a non-empty string');
  }
}
