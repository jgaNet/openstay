/** What an account may do on a listing, in Payments' own words (ADR 36): its host, a manager or a viewer of its organisation. */
export type ListingRole = 'host' | 'manager' | 'viewer';

/**
 * What Payments asks about a listing: which role the account holds on it, to decide who may refund a booking at it and who may read
 * its refunds. Listings owns the listing, its host and the membership of its organisation; Payments asks in its own words, through this
 * port, answered by an adapter over Listings' read port (ADR 36). Read when the command or query runs, and never cached.
 */
export interface IListingActors {
  /** The role the account holds on the listing, or null: a stranger holds none, and a listing that is not known gives none. */
  roleOn({ listingId, accountId }: { listingId: string; accountId: string }): Promise<ListingRole | null>;
}
