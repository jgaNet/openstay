/**
 * What Listings says of a listing for one account, as Pricing reads it when a command or a query runs: whose listing it is,
 * its nightly price, whether it is archived, and what the account may do with it (ADR 27, ADR 45). Pricing owns the question;
 * the answer comes from an adapter over Listings' and Accounts' read models, so Listings keeps the rule of who owns and manages what.
 */
export interface ListingFacts {
  /** The listing's host: the one account whose listing it is. */
  hostId: string;
  /** The listing's own nightly price, in cents: what each night costs unless a season prices it. */
  nightlyPrice: number;
  /** Whether the host hosts for free (the free-hosting storm): no price is set on it, and every price setting is refused. */
  free: boolean;
  /** The currency every price of the listing is in, ISO 4217 (ADR 86). */
  currency: string;
  /** Whether the listing is archived: its prices change no more. */
  archived: boolean;
  /** Whether the account manages the organisation the listing is in, as its owner or one of its managers; false for an account that does not. */
  managesOrganisation: boolean;
  /** Whether the account may see the listing, as a screen would show it: a published one is seen by anyone (ADR 27). */
  visibleToCaller: boolean;
}

export interface IListingHosts {
  /** The listing as Listings states it for the account (`null` when there is none), or `null` when there is no listing with that id. */
  findListing(listingId: string, accountId: string | null): Promise<ListingFacts | null>;
}
