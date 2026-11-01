import { Exception } from '@Architecture/Domain';

const SERVICE = 'Accounts';

/** The password is shorter than the minimum: refused before anything is stored. */
export class PasswordTooShort extends Exception {
  constructor({ minimum }: { minimum: number }) {
    super({
      service: SERVICE,
      type: 'PasswordTooShort',
      message: `The password has at least ${minimum} characters`,
      context: { minimum },
    });
  }
}

/** An account has at least one role: a sign-up with none is refused. */
export class NoRoleGiven extends Exception {
  constructor() {
    super({ service: SERVICE, type: 'NoRoleGiven', message: 'An account has at least one role: traveller or host' });
  }
}

/** Only the roles traveller and host exist. */
export class UnknownRole extends Exception {
  constructor({ role }: { role: string }) {
    super({
      service: SERVICE,
      type: 'UnknownRole',
      message: 'The roles are traveller and host',
      context: { role },
    });
  }
}

/** Another account already uses this email, whatever its case. */
export class EmailAlreadyUsed extends Exception {
  constructor({ email }: { email: string }) {
    super({
      service: SERVICE,
      type: 'EmailAlreadyUsed',
      message: 'An account already uses this email',
      context: { email },
    });
  }
}
