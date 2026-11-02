import { Exception } from '@Architecture/Domain';

const SERVICE = 'Pricing';

/** The last-minute discount is refused when its days are not a whole number from 1 to 30, or its percentage not a whole number from 0 to 50. */
export class LastMinuteDiscountInvalid extends Exception {
  constructor({ withinDays, percent }: { withinDays: unknown; percent: unknown }) {
    super({
      service: SERVICE,
      type: 'LastMinuteDiscountInvalid',
      message:
        'The last-minute discount applies to stays starting within 1 to 30 days, as a whole number, and is a whole percentage from 0 to 50',
      context: { withinDays, percent },
    });
  }
}
