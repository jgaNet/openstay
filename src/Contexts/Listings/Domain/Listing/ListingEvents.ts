import { DomainEvent } from '@Architecture/Domain';

/** A host drafted a listing: the fact the Listing aggregate records when it is created. */
export class ListingDraftedEvent extends DomainEvent<{ listingId: string; hostId: string }> {}

/** A host changed what a listing says about its place. */
export class ListingDescribedEvent extends DomainEvent<{ listingId: string }> {}

/** A listing became bookable. Published again after a suspension, it records this fact again. */
export class ListingPublishedEvent extends DomainEvent<{ listingId: string }> {}

/** A listing stopped being bookable, until its host publishes it again. */
export class ListingSuspendedEvent extends DomainEvent<{ listingId: string }> {}

/** A listing is gone for good: it changes no more. */
export class ListingArchivedEvent extends DomainEvent<{ listingId: string }> {}

/** A host changed how short or how long a stay the listing takes. */
export class StayLimitsSetEvent extends DomainEvent<{ listingId: string }> {}

/** A host declared the city's tourist tax of the listing, per guest and per night. */
export class TouristTaxDeclaredEvent extends DomainEvent<{ listingId: string }> {}

/** A host set how the listing is booked: instantly, or on request. A request already made stays a request. */
export class BookingModeSetEvent extends DomainEvent<{ listingId: string; mode: string }> {}

/** A host declared the amenities of a listing: the whole set, which replaces the one before. */
export class AmenitiesDeclaredEvent extends DomainEvent<{ listingId: string }> {}

/** A host declared the house rules of a listing: pets, smoking and events, and the times of arrival and departure. */
export class HouseRulesDeclaredEvent extends DomainEvent<{ listingId: string }> {}

/** A host placed a listing on the map, or moved it: the place is the one the listing has from then on. */
export class ListingLocatedEvent extends DomainEvent<{ listingId: string }> {}

/** A host set a nightly price for a range of nights: those nights take it, replacing the price they had. */
export class SeasonalPriceSetEvent extends DomainEvent<{ listingId: string }> {}

/** A host cleared a range of nights: they go back to the listing's nightly price. */
export class SeasonalPricesClearedEvent extends DomainEvent<{ listingId: string }> {}

/** A host set the weekly and the monthly discounts of a listing: the ones a quote given from now on computes from. */
export class DiscountsSetEvent extends DomainEvent<{ listingId: string }> {}

/** A host set the window a stay may start in: how much notice it needs and how far ahead it may start. */
export class BookingWindowSetEvent extends DomainEvent<{ listingId: string }> {}

/** A host set the weekdays a stay may start on, and the weekdays it may end on: the ones a quote given from now on checks. */
export class ArrivalDaysSetEvent extends DomainEvent<{ listingId: string }> {}

/** A host moved a listing into an organisation: from then on it belongs to that organisation, and to no other. */
export class ListingMovedToOrganisationEvent extends DomainEvent<{ listingId: string; organisationId: string }> {}
