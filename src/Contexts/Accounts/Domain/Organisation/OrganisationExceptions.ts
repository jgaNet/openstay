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
