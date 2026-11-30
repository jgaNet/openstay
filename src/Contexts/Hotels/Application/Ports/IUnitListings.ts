/**
 * A unit's listing as Hotels reads it, in Hotels' words: the organisation it is in, where it is in its life, and its cover photo — the
 * first of its photos, or none. Listings keeps every one of these facts (ADR 109).
 */
export interface UnitListing {
  id: string;
  organisationId: string | null;
  /** `draft`, `published`, `suspended` or `archived`: only a published unit is offered to a traveller. */
  status: string;
  coverPhotoUrl: string | null;
}

/**
 * The listings Hotels reads its units from: whether a listing exists, which organisation it is in, whether it is published, and its
 * cover. Hotels owns the question and keeps no copy; the answer comes from an adapter over Listings' read model (the hotels storm).
 */
export interface IUnitListings {
  /** The listing with this id, in whatever state, or null when there is none. */
  find(listingId: string): Promise<UnitListing | null>;
  /** The listings of these ids that exist, in the order given. */
  findMany(listingIds: string[]): Promise<UnitListing[]>;
}
