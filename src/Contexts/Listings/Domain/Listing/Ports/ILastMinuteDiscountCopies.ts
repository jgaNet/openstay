import { IResult } from '@Architecture/Domain';

/** The last-minute discount of a listing as Pricing set it: the days it reaches and the percentage it takes off the nights. */
export interface LastMinuteDiscountCopy {
  withinDays: number;
  percent: number;
}

/**
 * Listings' copy of the last-minute discount Pricing owns, kept for its own read side so that a listing shows its discount
 * without importing Pricing (docs/adr/0044-the-last-minute-discount.md). The copy is written only from Pricing's published event.
 */
export interface ILastMinuteDiscountCopies {
  /** Stores the discount of the listing, replacing the one it had. */
  record(listingId: string, discount: LastMinuteDiscountCopy): Promise<IResult<unknown>>;
}
