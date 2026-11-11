import { Exception } from '@Architecture/Domain';

/** A reason is one of inaccurate, scam, offensive, unsafe or other. */
export class InvalidListingReportReason extends Exception {
  constructor(reason: string | null) {
    super({
      service: 'Moderation',
      type: 'InvalidListingReportReason',
      message: 'A reason is one of inaccurate, scam, offensive, unsafe, other',
      context: { reason },
    });
  }
}

/** The details of a report are at most 1,000 characters. */
export class InvalidListingReportDetails extends Exception {
  constructor(length: number | null) {
    super({
      service: 'Moderation',
      type: 'InvalidListingReportDetails',
      message: 'The details of a report are at most 1,000 characters',
      context: { length },
    });
  }
}

/** The host of a listing, and the members of its organisation, do not report it. */
export class CannotReportThisListing extends Exception {
  constructor(listingId: string) {
    super({
      service: 'Moderation',
      type: 'CannotReportThisListing',
      message: 'The host and the members of its organisation do not report their own listing',
      context: { listingId },
    });
  }
}

/** The account has an open report of this listing already: it waits for the administrators. */
export class ListingAlreadyReported extends Exception {
  constructor(listingId: string) {
    super({
      service: 'Moderation',
      type: 'ListingAlreadyReported',
      message: 'You have an open report of this listing already',
      context: { listingId },
    });
  }
}
