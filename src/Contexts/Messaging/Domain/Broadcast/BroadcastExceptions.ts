import { Exception } from '@Architecture/Domain';

/** The refusals of a message to a group of accounts (ADR 132). */
export class InvalidAudience extends Exception {
  constructor(reason: string) {
    super({
      service: 'Messaging',
      type: 'InvalidAudience',
      message:
        'An audience is chosen accounts (1 to 500 ids), every host, every traveller or everyone; only chosen accounts name ids',
      context: { reason },
    });
  }
}

export class UnknownRecipients extends Exception {
  constructor(accountIds: string[]) {
    super({
      service: 'Messaging',
      type: 'UnknownRecipients',
      message: 'Every chosen account is an open account',
      context: { accountIds },
    });
  }
}

export class NoRecipients extends Exception {
  constructor(kind: string) {
    super({
      service: 'Messaging',
      type: 'NoRecipients',
      message: 'The audience holds no account to write to',
      context: { kind },
    });
  }
}
