import { Exception } from '@Architecture/Domain';

/** The name of an organisation is 1 to 100 characters, and is not only spaces. */
export class InvalidOrganisationName extends Exception {
  constructor(name: unknown) {
    super({
      service: 'Accounts',
      type: 'InvalidOrganisationName',
      message: 'The name has 1 to 100 characters, and is not only spaces',
      context: { name },
    });
  }
}

/** Only a host lets places as an organisation, so only a host creates one. */
export class NotAHost extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'NotAHost', message: 'Only a host may create an organisation' });
  }
}

/** Only the owner of an organisation brings members in, changes their permission and removes them. */
export class NotTheOwner extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'NotTheOwner',
      message: 'Only the owner of an organisation manages its members',
    });
  }
}

/** A member is a manager or a viewer, and no other permission. */
export class InvalidPermission extends Exception {
  constructor(role: unknown) {
    super({
      service: 'Accounts',
      type: 'InvalidPermission',
      message: 'A member is a manager or a viewer',
      context: { role },
    });
  }
}

/** The owner of an organisation is no member of it: it has every permission already. */
export class OwnerCannotBeMember extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'OwnerCannotBeMember',
      message: 'The owner of an organisation is no member of it',
    });
  }
}

/** Only an account that is a member of the organisation can be removed from it. */
export class NotAMember extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'NotAMember', message: 'The account is not a member of the organisation' });
  }
}

/** A member is brought in by the email of an account, and no account has that email. */
export class NoAccountWithEmail extends Exception {
  constructor(email: string) {
    super({
      service: 'Accounts',
      type: 'NoAccountWithEmail',
      message: 'No account has that email',
      context: { email },
    });
  }
}
