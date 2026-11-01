import { Exception } from '@Architecture/Domain';

const SERVICE = 'Listings';

/**
 * A booking window is a notice of 0 to 30 days and an advance of 1 to 730 days, whole numbers, and the notice is not
 * longer than the advance.
 */
export class BookingWindowInvalid extends Exception {
  constructor({ minNoticeDays, maxAdvanceDays }: { minNoticeDays: unknown; maxAdvanceDays: unknown }) {
    super({
      service: SERVICE,
      type: 'BookingWindowInvalid',
      message:
        'A booking window is a notice of 0 to 30 days and an advance of 1 to 730 days, whole numbers, the notice not longer than the advance',
      context: { minNoticeDays, maxAdvanceDays },
    });
  }
}
