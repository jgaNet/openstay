import { Exception, NotFoundException } from '@Architecture/Domain';

const SERVICE = 'Accounts';

/** The name is 1 to 100 characters once its spaces are trimmed. */
export class OrganisationNameInvalid extends Exception {
  constructor({ length }: { length: number }) {
    super({
      service: SERVICE,
      type: 'OrganisationNameInvalid',
      message: 'The name has 1 to 100 characters, not only spaces',
      context: { length },
    });
  }
}

/** Only an account with the host role creates an organisation. */
export class NotAHost extends Exception {
  constructor() {
    super({ service: SERVICE, type: 'NotAHost', message: 'Only a host creates an organisation' });
  }
}

/** A permission is `manager` or `viewer`; any other word is refused. */
export class UnknownPermission extends Exception {
  constructor({ value }: { value: string }) {
    super({
      service: SERVICE,
      type: 'UnknownPermission',
      message: 'A permission is manager or viewer',
      context: { value },
    });
  }
}

/** Only the owner of an organisation brings its members in and removes them. */
export class NotTheOwnerOfOrganisation extends Exception {
  constructor({ organisationId }: { organisationId: string }) {
    super({
      service: SERVICE,
      type: 'NotTheOwnerOfOrganisation',
      message: 'Only the owner of an organisation brings in or removes its members',
      context: { organisationId },
    });
  }
}

/** The owner of an organisation is no member of it: it is not added. */
export class OwnerIsNoMember extends Exception {
  constructor({ organisationId }: { organisationId: string }) {
    super({
      service: SERVICE,
      type: 'OwnerIsNoMember',
      message: 'The owner of an organisation is no member of it',
      context: { organisationId },
    });
  }
}

/** The account is not a member of the organisation, so it cannot be removed from it. */
export class NotAMember extends NotFoundException {
  constructor({ organisationId, accountId }: { organisationId: string; accountId: string }) {
    super(SERVICE, 'The account is not a member of the organisation', { organisationId, accountId });
  }
}

/** No account has the email an owner names, so it cannot be brought in. */
export class NoAccountWithEmail extends NotFoundException {
  constructor() {
    super(SERVICE, 'No account has this email');
  }
}
