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

/** What a traveller is told a stay costs. A quote is a snapshot: later changes to the listing leave it as it was. */
export interface Quote {
  readonly id: string;
  readonly listingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly guests: number;
  readonly nights: number;
  readonly lines: readonly QuoteLine[];
  readonly total: number;
  /** The promotion code, in capitals, whose discount the quote applied; `null` when it applied none of a code. */
  readonly code: string | null;
  readonly cancellationPolicy: CancellationPolicy;
  readonly validUntil: string;
  /** The house rules of the listing when the quote was given. */
  readonly houseRules: HouseRules;
}
