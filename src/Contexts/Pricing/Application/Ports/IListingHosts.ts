/** What an account may do on a listing, in Pricing's own words: its host, a manager or a viewer of its organisation. */
export type ListingRole = 'host' | 'manager' | 'viewer';

/**
 * What Pricing asks about a listing: which role the account holds on it, to decide who prices it. Listings owns the listing, its
 * host and the membership of its organisation; Pricing asks in its own words, through this port, answered by an adapter over
 * Listings' read port. Read when the command runs, and never cached.
 */
export interface IListingHosts {
  /** The role the account holds on the listing, or null: a stranger holds none, and neither does anyone on a listing that is not known. */
  roleOn({ listingId, accountId }: { listingId: string; accountId: string }): Promise<ListingRole | null>;
}
