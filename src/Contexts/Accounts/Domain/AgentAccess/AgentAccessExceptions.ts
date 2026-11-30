import { Exception } from '@Architecture/Domain';

/**
 * The person revoked this client's access: every call of the pair is refused from then on, however valid the token the
 * provider issued still is (ADR 104). The client learns it at once, and tells the person.
 */
export class AccessRevoked extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'AccessRevoked',
      message: 'The account revoked this client’s access: it acts for it no more',
    });
  }
}

/** Only the account an access was granted for revokes it. */
export class NotYourAgentAccess extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'NotYourAgentAccess',
      message: 'Only the account the access was granted for revokes it',
    });
  }
}

/** The access was revoked already: there is nothing to revoke. */
export class AgentAccessAlreadyRevoked extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'AgentAccessAlreadyRevoked', message: 'This access was revoked already' });
  }
}
