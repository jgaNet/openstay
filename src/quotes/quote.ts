import type { HouseRules } from '../listings/house-rules';
import type { CancellationPolicy } from '../listings/listing';

/** Who a line of a quote is for: the host, an external body such as the city, or the platform. */
export const PARTIES = ['host', 'external', 'platform'] as const;
export type Party = (typeof PARTIES)[number];

/** One named amount of a quote, in cents, and whom it is for. */
export interface QuoteLine {
  readonly label: string;
  readonly for: Party;
  readonly amount: number;
}

/** The price of one night of a stay, in cents, before any discount: its season's price, or the listing's nightly price. */
export interface NightlyPrice {
  readonly date: string;
  readonly price: number;
}

/** What a traveller is told a stay costs. A quote is a snapshot: later changes to the listing leave it as it was. */
export interface Quote {
  readonly id: string;
  readonly listingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly guests: number;
  readonly nights: number;
  /** The price of each night, in date order. Their sum is the amount of the nights line. */
  readonly nightlyPrices: readonly NightlyPrice[];
  readonly lines: readonly QuoteLine[];
  readonly total: number;
  /** The promotion code, in capitals, whose discount the quote applied; `null` when it applied none of a code. */
  readonly code: string | null;
  readonly cancellationPolicy: CancellationPolicy;
  readonly validUntil: string;
  /** The house rules of the listing when the quote was given. */
  readonly houseRules: HouseRules;
}
