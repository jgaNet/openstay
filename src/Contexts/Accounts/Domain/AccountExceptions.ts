import { Exception } from '@Architecture/Domain';

import { Password } from '@Contexts/Accounts/Domain/Password';

export class WeakPassword extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'WeakPassword',
      message: `A password has at least ${Password.MIN_LENGTH} characters`,
    });
  }
}

export class NoRoleGiven extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'NoRoleGiven', message: 'An account has at least one role' });
  }
}

export class UnknownAccountRole extends Exception {
  constructor({ role }: { role: string }) {
    super({ service: 'Accounts', type: 'UnknownAccountRole', message: 'Unknown role', context: { role } });
  }
}

export class EmailAlreadyUsed extends Exception {
  constructor({ email }: { email: string }) {
    super({
      service: 'Accounts',
      type: 'EmailAlreadyUsed',
      message: 'An account already uses this email',
      context: { email },
    });
  }
}

export class AccountHasStayToCome extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'AccountHasStayToCome',
      message: 'An account with a stay to come cannot be closed until it is over',
    });
  }
}
