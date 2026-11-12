import { Exception } from '@Architecture/Domain';

export class EmailAlreadyVerified extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'EmailAlreadyVerified', message: 'The email is verified already' });
  }
}

/** The code the port proposed is not six digits: the source proposed what the domain does not keep. */
export class MalformedEmailCode extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'MalformedEmailCode', message: 'The code has six digits' });
  }
}

export class WrongEmailCode extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'WrongEmailCode', message: 'The code is wrong' });
  }
}

export class EmailCodeExpired extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'EmailCodeExpired', message: 'The code has expired: ask for a new one' });
  }
}

/** No code is asked for, or the one asked for is spent: verified, given five wrong codes, or replaced by nothing. */
export class NoValidEmailCode extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'NoValidEmailCode', message: 'No code is asked for, or the code is spent' });
  }
}
