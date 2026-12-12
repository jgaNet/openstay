import { Exception } from '@Architecture/Domain';

import { OUTSIDE_CHANNELS } from './OutsideChannel';

/** A channel is one of the closed list (the outside-stays storm). */
export class InvalidOutsideChannel extends Exception {
  constructor(channel: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidOutsideChannel',
      message: `The channel of a stay taken elsewhere is one of ${OUTSIDE_CHANNELS.join(', ')}`,
      context: { channel },
    });
  }
}

/** A guest's name is a text of 1 to 100 characters, once trimmed. */
export class InvalidOutsideGuestName extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'InvalidOutsideGuestName',
      message: "The guest's name is 1 to 100 characters",
    });
  }
}

/** The guests of a stay taken elsewhere are a whole number, from 1 to 50. */
export class InvalidOutsideGuests extends Exception {
  constructor(guests: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidOutsideGuests',
      message: 'The number of guests is a whole number from 1 to 50',
      context: { guests },
    });
  }
}

/** The amount of a stay taken elsewhere is a whole number of the currency's minor unit, from 0 to 100,000,000. */
export class InvalidOutsideAmount extends Exception {
  constructor(amount: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidOutsideAmount',
      message: "The amount is a whole number of the currency's minor unit, from 0 to 100000000",
      context: { amount },
    });
  }
}

/** An amount means nothing without its currency: a stay with an amount has a currency. */
export class OutsideAmountWithoutCurrency extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'OutsideAmountWithoutCurrency',
      message: 'An amount is given with its currency',
    });
  }
}

/** The notes on a stay taken elsewhere are at most 2,000 characters. */
export class InvalidOutsideNotes extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'InvalidOutsideNotes',
      message: 'The notes are at most 2000 characters',
    });
  }
}

/** A stay an outside calendar holds follows its event: it ends when the event leaves the calendar, never by the host's hand. */
export class ImportedStayNotCancellable extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'ImportedStayNotCancellable',
      message: 'A stay an outside calendar holds is cancelled on that calendar, not here',
    });
  }
}

/** A stay cancelled is not cancelled again, nor completed. */
export class OutsideStayCancelled extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'OutsideStayCancelled',
      message: 'The stay taken elsewhere was cancelled',
    });
  }
}

/** Only the host of the listing, or a manager of its organisation, records, completes or cancels a stay taken elsewhere. */
export class NotTheStayHost extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NotTheStayHost',
      message: 'Only the host of the listing, or a manager of its organisation, acts on its stays taken elsewhere',
    });
  }
}
