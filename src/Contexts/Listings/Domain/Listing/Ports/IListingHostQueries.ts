/** Who hosts a listing and which organisation holds it, whatever the listing's state. */
export interface ListingHostRecord {
  hostId: string;
  /** The organisation the listing belongs to, or null while its host keeps it alone. */
  organisationId: string | null;
  /** Whether the listing is archived: an archived listing takes no prices. */
  archived: boolean;
}

/**
 * The host and the organisation of one listing, asked by a context that prices it before it changes what it owns
 * (Pricing's ListingHosts port; docs/adr/0043-the-extra-guest-fee.md). It lives in Listings' Domain, and its adapter sits in
 * the asking context's Infrastructure.
 */
export interface IListingHostQueries {
  /** The host and the organisation of the listing with this id, or undefined for an id never used. */
  hostOf(id: string): Promise<ListingHostRecord | undefined>;
}
