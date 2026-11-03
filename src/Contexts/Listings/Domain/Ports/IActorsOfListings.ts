/**
 * What an account may do on a listing, in Listings' own words (ADR 28, ADR 36): `host` for the one who hosts it, `manager` and
 * `viewer` for a member of the organisation it is in, and nothing (null) for anyone else.
 */
export type ListingActor = 'host' | 'manager' | 'viewer';

/**
 * The read port of Listings that other contexts ask who acts for a listing: its host, or a member of its organisation with the
 * permission Accounts gives it. Answered from the listing's terms and the membership, read when it is asked and never cached. The
 * asking context translates the answer through a port it owns (ADR 36).
 */
export interface IActorsOfListings {
  /** The role the account holds on the listing, or null: a listing that does not exist, and a stranger, hold none. */
  roleOn({ listingId, accountId }: { listingId: string; accountId: string }): Promise<ListingActor | null>;
}
