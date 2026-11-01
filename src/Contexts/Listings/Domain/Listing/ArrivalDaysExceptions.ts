import { Exception } from '@Architecture/Domain';

const SERVICE = 'Listings';

/**
 * The arrival days are a non-empty list of the days monday to sunday for check-in, and the same for check-out: a day
 * outside the seven, or an empty list, is refused.
 */
export class ArrivalDaysInvalid extends Exception {
  constructor({ checkInDays, checkOutDays }: { checkInDays: unknown; checkOutDays: unknown }) {
    super({
      service: SERVICE,
      type: 'ArrivalDaysInvalid',
      message: 'The arrival days are a non-empty list of the days monday to sunday for check-in, and one for check-out',
      context: { checkInDays, checkOutDays },
    });
  }
}
