import { Exception } from '@Architecture/Domain';

/** The legal name is 1 to 200 characters, and not only spaces (request 78). */
export class TraderLegalNameLength extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'TraderLegalNameLength',
      message: 'The legal name has 1 to 200 characters',
    });
  }
}

/** The registration number is 1 to 50 characters, and not only spaces (request 78). */
export class TraderRegistrationNumberLength extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'TraderRegistrationNumberLength',
      message: 'The registration number has 1 to 50 characters',
    });
  }
}

/** The address is 1 to 500 characters, and not only spaces (request 78). */
export class TraderAddressLength extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'TraderAddressLength',
      message: 'The address has 1 to 500 characters',
    });
  }
}

/** The consumer mediator's name is 1 to 200 characters, and not only spaces (terms, article 6.9). */
export class TraderMediatorNameLength extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'TraderMediatorNameLength',
      message: "The consumer mediator's name has 1 to 200 characters",
    });
  }
}

/** The consumer mediator's website is an https address of at most 300 characters (terms, article 6.9). */
export class TraderMediatorWebsite extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'TraderMediatorWebsite',
      message: "The consumer mediator's website is an https address of at most 300 characters",
    });
  }
}

/** Only a host has trader information: an account that is not a host cannot declare or clear it (request 78). */
export class NotAHost extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'NotAHost', message: 'Only a host has trader information' });
  }
}
