import { Exception } from '@Architecture/Domain';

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
