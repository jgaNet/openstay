import { Exception } from '@Architecture/Domain';

const SERVICE = 'Listings';

/** A listing's booking mode is `instant` or `request`. */
export class BookingModeInvalid extends Exception {
  constructor({ mode }: { mode: string }) {
    super({
      service: SERVICE,
      type: 'BookingModeInvalid',
      message: 'A booking mode is instant or request',
      context: { mode },
    });
  }
}
