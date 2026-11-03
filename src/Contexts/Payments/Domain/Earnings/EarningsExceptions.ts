import { Exception } from '@Architecture/Domain';

const SERVICE = 'Payments';

/** The year of the earnings is written YYYY, and is a year of the calendar. */
export class EarningsYearInvalid extends Exception {
  constructor({ year }: { year: string }) {
    super({
      service: SERVICE,
      type: 'EarningsYearInvalid',
      message: 'The year of the earnings is written YYYY',
      context: { year },
    });
  }
}
