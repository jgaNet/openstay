import { Exception } from '@Architecture/Domain';

const SERVICE = 'Booking';

/** A hold that was released, used, or whose time has passed cannot be released or used again. */
export class HoldNotRunning extends Exception {
  constructor({ holdId }: { holdId: string }) {
    super({
      service: SERVICE,
      type: 'HoldNotRunning',
      message: 'A hold that was released, used or has run out cannot be changed',
      context: { holdId },
    });
  }
}

/** A traveller holds at most three stays at a time: a fourth is refused. */
export class HoldLimitReached extends Exception {
  constructor({ travellerId, limit }: { travellerId: string; limit: number }) {
    super({
      service: SERVICE,
      type: 'HoldLimitReached',
      message: 'A traveller holds at most three stays at a time',
      context: { travellerId, limit },
    });
  }
}
