import { Exception } from '@Architecture/Domain';

/** Two-factor sign-in is on already: a new secret is refused until it is turned off (request 77). */
export class TwoFactorAlreadyOn extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'TwoFactorAlreadyOn', message: 'Two-factor sign-in is on already' });
  }
}

/** Two-factor sign-in is not on, so there is nothing to turn off. */
export class TwoFactorNotOn extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'TwoFactorNotOn', message: 'Two-factor sign-in is not on' });
  }
}

/** Confirming is asked for with no secret asked for before: the account asks for one first. */
export class TwoFactorNotStarted extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'TwoFactorNotStarted', message: 'No secret is asked for: ask for one first' });
  }
}

/** The code is not one of the codes of the steps around now, or is one used already (request 77). */
export class WrongTwoFactorCode extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'WrongTwoFactorCode', message: 'The code is wrong or was used already' });
  }
}

/** A sign-in with two-factor sign-in on was given no valid code and no unused recovery code (request 77). */
export class TwoFactorRequired extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'TwoFactorRequired', message: 'A code or a recovery code is required' });
  }
}

/** The secret the port proposed is not 32 base32 characters: the source proposed what the domain does not keep. */
export class MalformedTwoFactorSecret extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'MalformedTwoFactorSecret', message: 'The secret is not 32 base32 characters' });
  }
}

/** The recovery codes the port proposed are not ten different codes of ten base32 characters. */
export class MalformedRecoveryCodes extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'MalformedRecoveryCodes',
      message: 'The recovery codes are not ten different codes',
    });
  }
}
