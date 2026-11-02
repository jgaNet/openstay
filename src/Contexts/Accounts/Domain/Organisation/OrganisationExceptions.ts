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
