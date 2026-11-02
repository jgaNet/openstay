/** Whose a listing is, as Listings says it: its host, and the organisation it belongs to, if any. */
export interface ListingHost {
  hostId: string;
  organisationId: string | undefined;
  /** Whether the listing is archived, which takes no prices (docs/adr/0047-bulk-nightly-prices.md). */
  archived: boolean;
}

/**
 * What Listings says about a listing that Pricing prices: who hosts it and in which organisation. Pricing asks it in its own
 * words, through this port, answered by an adapter over Listings' read side (docs/adr/0043-the-extra-guest-fee.md).
 */
export interface IListingHosts {
  /** The host and the organisation of the listing with this id, or undefined for an id never used. */
  hostOf(listingId: string): Promise<ListingHost | undefined>;
}
