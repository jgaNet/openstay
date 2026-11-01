import { Exception } from '@Architecture/Domain';

export class NotYourHold extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NotYourHold',
      message: 'Only the traveller who holds nights releases the hold',
    });
  }
}

export class HoldNotRunning extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'HoldNotRunning',
      message: 'The hold is over: it was released, used, or its time has passed',
    });
  }
}

export class TooManyHolds extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'TooManyHolds',
      message: 'A traveller holds at most three stays at a time: release one first',
    });
  }
}
