import { Exception } from '@Architecture/Domain';

const SERVICE = 'Listings';

/** A discount is a whole percentage of the nights, from 0 to 50. */
export class DiscountInvalid extends Exception {
  constructor({ weeklyPercent, monthlyPercent }: { weeklyPercent: unknown; monthlyPercent: unknown }) {
    super({
      service: SERVICE,
      type: 'DiscountInvalid',
      message: 'A discount is a whole percentage from 0 to 50, for the weekly and for the monthly stay',
      context: { weeklyPercent, monthlyPercent },
    });
  }
}
