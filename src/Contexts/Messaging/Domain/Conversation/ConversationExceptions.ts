import { Exception } from '@Architecture/Domain';

/** The refusals of the Messaging context: one class per rule, so that a client can act on each differently. */
export class InvalidMessageText extends Exception {
  constructor(length: unknown) {
    super({
      service: 'Messaging',
      type: 'InvalidMessageText',
      message: 'A message is a text of 1 to 2,000 characters',
      context: { length },
    });
  }
}

export class CannotWriteToYourOwnListing extends Exception {
  constructor() {
    super({
      service: 'Messaging',
      type: 'CannotWriteToYourOwnListing',
      message: 'The host of a listing cannot write to their own listing',
    });
  }
}

export class ViewersDoNotWrite extends Exception {
  constructor() {
    super({
      service: 'Messaging',
      type: 'ViewersDoNotWrite',
      message: 'A viewer of the organisation reads the conversation and writes nothing in it',
    });
  }
}

export class NotYourBooking extends Exception {
  constructor() {
    super({
      service: 'Messaging',
      type: 'NotYourBooking',
      message: 'A conversation is about a booking of the traveller, of the listing it is about',
    });
  }
}
