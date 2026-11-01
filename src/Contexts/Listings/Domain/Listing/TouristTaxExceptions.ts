import { Exception } from '@Architecture/Domain';

const SERVICE = 'Listings';

/** The tourist tax is a whole number of cents per guest and per night, zero or more. */
export class TouristTaxInvalid extends Exception {
  constructor({ perGuestPerNight }: { perGuestPerNight: number }) {
    super({
      service: SERVICE,
      type: 'TouristTaxInvalid',
      message: 'The tourist tax is a whole number of cents per guest and per night, zero or more',
      context: { perGuestPerNight },
    });
  }
}
