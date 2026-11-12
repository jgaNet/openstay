import { Exception } from '@Architecture/Domain';

/** A subject is 1 to 200 characters, and not only spaces. */
export class InvalidTicketSubject extends Exception {
  constructor(length: number) {
    super({
      service: 'Support',
      type: 'InvalidTicketSubject',
      message: 'A subject is 1 to 200 characters, and not only spaces',
      context: { length },
    });
  }
}

/** A ticket's text, or a message, is 1 to 2,000 characters, and not only spaces. */
export class InvalidTicketText extends Exception {
  constructor(length: number) {
    super({
      service: 'Support',
      type: 'InvalidTicketText',
      message: 'A message is 1 to 2,000 characters, and not only spaces',
      context: { length },
    });
  }
}

/** The admin listing filters by one of open, answered or closed, or by nothing. */
export class InvalidTicketStatus extends Exception {
  constructor(status: string) {
    super({
      service: 'Support',
      type: 'InvalidTicketStatus',
      message: 'A status is open, answered or closed',
      context: { status },
    });
  }
}
