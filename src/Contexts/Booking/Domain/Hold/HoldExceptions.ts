import { Exception } from '@Architecture/Domain';

/** A traveller holds at most so many stays at a time; the next one waits until one of them ends. */
export class TooManyHolds extends Exception {
  constructor(limit: number) {
    super({
      service: 'Booking',
      type: 'TooManyHolds',
      message: `A traveller holds at most ${limit} stays at a time`,
      context: { limit },
    });
  }
}

/** Only the traveller who holds the nights releases the hold. */
export class HoldNotTheTravellers extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'HoldNotTheTravellers', message: 'Only its traveller releases a hold' });
  }
}

/** A hold released, used or past its time has ended: there is nothing left to release. */
export class HoldNotRunning extends Exception {
  constructor(status: string) {
    super({
      service: 'Booking',
      type: 'HoldNotRunning',
      message: 'The hold has ended: it was released, used, or its time has passed',
      context: { status },
    });
  }
}
