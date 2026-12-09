/**
 * A unit's listing as Hotels reads it, in Hotels' words: the organisation it is in, where it is in its life, and its cover photo — the
 * first of its photos, or none. Listings keeps every one of these facts (ADR 109).
 */
export interface UnitListing {
  id: string;
  organisationId: string | null;
  /** The account that hosts it: an example's host is a demo account (ADR 136). */
  hostId: string;
  /** `draft`, `published`, `suspended` or `archived`: only a published unit is offered to a traveller. */
  status: string;
  coverPhotoUrl: string | null;
}

/**
 * The listings Hotels reads its units from: whether a listing exists, which organisation it is in, whether it is published, and its
 * cover; and the countries a listing may be in, which an establishment is opened in (the room-type-description storm). Hotels owns the
 * question and keeps no copy; the answer comes from an adapter over Listings (the hotels storm).
 */
export interface IUnitListings {
  /** The listing with this id, in whatever state, or null when there is none. */
  find(listingId: string): Promise<UnitListing | null>;
  /** The listings of these ids that exist, in the order given. */
  findMany(listingIds: string[]): Promise<UnitListing[]>;
  /** The countries a listing may be in, by their ISO 3166-1 alpha-2 code, in capitals: the only ones an establishment is opened in. */
  countries(): Promise<string[]>;
}
