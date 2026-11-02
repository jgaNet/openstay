import { Exception } from '@Architecture/Domain';

const SERVICE = 'Payments';

/** A month of the tourist tax is written YYYY-MM, and is a month of the calendar. */
export class TouristTaxMonthInvalid extends Exception {
  constructor({ month }: { month: string }) {
    super({
      service: SERVICE,
      type: 'TouristTaxMonthInvalid',
      message: 'The month of the tourist tax is written YYYY-MM',
      context: { month },
    });
  }
}
