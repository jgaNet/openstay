import { Exception } from '@Architecture/Domain';

/** A monthly donation is stopped or changed by its donor alone; to anyone else it does not exist (ADR 139). */
export class MonthlyDonationNotYours extends Exception {
  constructor(monthlyDonationId: string) {
    super({
      service: 'Sustainability',
      type: 'MonthlyDonationNotYours',
      message: 'Only its donor may stop or change a monthly donation',
      context: { monthlyDonationId },
    });
  }
}

/** A monthly donation that is stopped or lapsed is ended for good: it is neither stopped again nor changed (ADR 139). */
export class MonthlyDonationEnded extends Exception {
  constructor(monthlyDonationId: string, status: string) {
    super({
      service: 'Sustainability',
      type: 'MonthlyDonationEnded',
      message: 'This monthly donation has ended; pledge a new one to give again',
      context: { monthlyDonationId, status },
    });
  }
}

/**
 * The amount of a monthly donation is changed from the next month on, and a pledge whose first month is not paid has none yet: its
 * donor stops it and pledges again (ADR 139).
 */
export class MonthlyDonationNotActive extends Exception {
  constructor(monthlyDonationId: string) {
    super({
      service: 'Sustainability',
      type: 'MonthlyDonationNotActive',
      message:
        'The first month of this monthly donation is not paid yet: stop it and pledge again to give another amount',
      context: { monthlyDonationId },
    });
  }
}
