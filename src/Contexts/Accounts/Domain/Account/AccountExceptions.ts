import { Exception } from '@Architecture/Domain';

export class PasswordTooShort extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'PasswordTooShort',
      message: 'The password has at least 8 characters',
    });
  }
}

export class InvalidRoles extends Exception {
  constructor(roles: unknown) {
    super({
      service: 'Accounts',
      type: 'InvalidRoles',
      message: 'Give at least one role: traveller, host, or both',
      context: { roles },
    });
  }
}

export class EmailAlreadyUsed extends Exception {
  constructor(email: string) {
    super({
      service: 'Accounts',
      type: 'EmailAlreadyUsed',
      message: 'An account already uses this email',
      context: { email },
    });
  }
}

/**
 * The address is one of Akoste's administrators' (ADMIN_EMAILS): no account takes it by signing up or by changing its email (ADR 155).
 * An administrator's account is made, and its address verified, before the address is put on the list.
 */
export class AdministratorEmailReserved extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'AdministratorEmailReserved',
      message: 'This address is reserved: no account takes it by signing up or by changing its email',
    });
  }
}
