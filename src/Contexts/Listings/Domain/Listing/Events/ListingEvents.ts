import { DomainEvent } from '@Architecture/Domain';

import { ListingDescriptionValue } from '@Contexts/Listings/Domain/Listing/ListingDescription';

/** A host described a new place: a draft, seen by its host only. */
export class ListingDraftedEvent extends DomainEvent<
  { listingId: string; hostId: string; draftedAt: string } & ListingDescriptionValue
> {}

/** The host replaced the listing's description. */
export class ListingDescribedEvent extends DomainEvent<{ listingId: string } & ListingDescriptionValue> {}

/**
 * The listing is published: anyone sees it, travellers may book it. Publishing again after a suspension
 * is this fact again; `firstPublishedAt` stays the moment it was first published (the storm's hot spot).
 */
export class ListingPublishedEvent extends DomainEvent<{
  listingId: string;
  hostId: string;
  publishedAt: string;
  firstPublishedAt: string;
}> {}

/** Nobody may book the listing until its host publishes it again. */
export class ListingSuspendedEvent extends DomainEvent<{ listingId: string; hostId: string }> {}

/** The listing is withdrawn for good: it changes no more. */
export class ListingArchivedEvent extends DomainEvent<{ listingId: string; hostId: string }> {}

/** The host set the shortest and the longest stay the listing takes, in nights. */
export class StayLimitsSetEvent extends DomainEvent<{ listingId: string; minNights: number; maxNights: number }> {}

/** The host declared the city's tourist tax on the listing, per guest and per night, in cents. */
export class TouristTaxDeclaredEvent extends DomainEvent<{ listingId: string; perGuestPerNight: number }> {}

/** The host set how the listing is booked: `instant`, confirmed at once, or `request`, which the host decides. */
export class BookingModeSetEvent extends DomainEvent<{ listingId: string; mode: string }> {}
