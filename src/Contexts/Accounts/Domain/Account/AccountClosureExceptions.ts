import { Exception } from '@Architecture/Domain';

/** A stay is to come, as traveller or as host: the account can be closed once it is over or cancelled. */
export class StayToCome extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'StayToCome',
      message: 'The account has a stay to come: it can be closed once that stay is over or cancelled',
    });
  }
}

export class AccountIsClosed extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'AccountIsClosed', message: 'The account is closed already' });
  }
}
