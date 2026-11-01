import { Exception } from '@Architecture/Domain';

export class InvalidOrganisationName extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'InvalidOrganisationName',
      message: 'An organisation name has 1 to 100 characters, and is not only spaces',
    });
  }
}

export class UnknownOrganisationPermission extends Exception {
  constructor({ role }: { role: string }) {
    super({
      service: 'Accounts',
      type: 'UnknownOrganisationPermission',
      message: `A member is a manager or a viewer, not ${role}`,
    });
  }
}

export class NotTheOrganisationOwner extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'NotTheOrganisationOwner',
      message: 'Only the owner of an organisation brings in or removes its members',
    });
  }
}

export class OwnerCannotBeMember extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'OwnerCannotBeMember',
      message: 'The owner of an organisation is no member of it',
    });
  }
}

export class NotAMember extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'NotAMember', message: 'The account is no member of this organisation' });
  }
}
