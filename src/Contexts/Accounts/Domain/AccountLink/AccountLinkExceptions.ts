import { Exception } from '@Architecture/Domain';

/**
 * The token names nobody Port Ouvert knows: it proves nothing, its email is not one the authorization server vouches for, or no
 * account carries that email. The person signs up on Port Ouvert with that email first (ADR 103).
 */
export class UnknownSubject extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'UnknownSubject',
      message: 'No Port Ouvert account answers to this identity: sign up with this email first',
    });
  }
}

/**
 * An account carries the token's email but has not verified it on Port Ouvert: both sides must have, so that an account made
 * with someone else's email is never taken by that email's owner, and the owner's token never lands on a stranger's account.
 */
export class AccountEmailNotVerified extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'AccountEmailNotVerified',
      message: 'Verify the email of your Port Ouvert account first',
    });
  }
}

/** Only the account a link was made for removes it. */
export class NotYourLink extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'NotYourLink', message: 'Only the account the link was made for removes it' });
  }
}

/** The link was removed already: there is nothing to remove. */
export class LinkAlreadyRemoved extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'LinkAlreadyRemoved', message: 'This link was removed already' });
  }
}
