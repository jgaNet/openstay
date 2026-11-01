import { DomainEvent } from '@Architecture/Domain';

/** What a lifecycle fact of a listing carries: the listing and its host, which is all a consumer needs today. */
export interface ListingFactPayload {
  listingId: string;
  hostId: string;
}

/** A host drafted a place. The listing exists, and only its host sees it. */
export class ListingDraftedEvent extends DomainEvent<ListingFactPayload> {}

/** A host replaced the description of a listing. */
export class ListingDescribedEvent extends DomainEvent<ListingFactPayload> {}

/** A listing became published: travellers can find and book it. Recorded again after a suspension. */
export class ListingPublishedEvent extends DomainEvent<ListingFactPayload> {}

/** A published listing was suspended: nobody can book it until its host publishes it again. */
export class ListingSuspendedEvent extends DomainEvent<ListingFactPayload> {}

/** A listing was archived, from any state; it changes no more. */
export class ListingArchivedEvent extends DomainEvent<ListingFactPayload> {}

/** A host set the shortest and the longest stay of a listing. */
export interface StayLimitsSetPayload extends ListingFactPayload {
  minNights: number;
  maxNights: number;
}

export class StayLimitsSetEvent extends DomainEvent<StayLimitsSetPayload> {}

/** A host declared the tourist tax of a listing: cents per guest and per night, 0 until declared. */
export interface TouristTaxDeclaredPayload extends ListingFactPayload {
  perGuestPerNight: number;
}

export class TouristTaxDeclaredEvent extends DomainEvent<TouristTaxDeclaredPayload> {}

/** A host set how the bookings of a listing are confirmed: `instant` or `request`. A request already made stays one (ADR 8). */
export interface BookingModeSetPayload extends ListingFactPayload {
  mode: string;
}

export class BookingModeSetEvent extends DomainEvent<BookingModeSetPayload> {}

/** A host declared the amenities of a listing: the whole set, in the order given. An empty set is none. */
export interface AmenitiesDeclaredPayload extends ListingFactPayload {
  amenities: string[];
}

export class AmenitiesDeclaredEvent extends DomainEvent<AmenitiesDeclaredPayload> {}

/** A host declared the house rules of a listing: pets, smoking and events, and the times guests arrive and leave. */
export interface HouseRulesDeclaredPayload extends ListingFactPayload {
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}

export class HouseRulesDeclaredEvent extends DomainEvent<HouseRulesDeclaredPayload> {}

/** A host placed a listing on the map: its latitude and longitude in degrees. A later placing replaces it. */
export interface ListingLocatedPayload extends ListingFactPayload {
  latitude: number;
  longitude: number;
}

export class ListingLocatedEvent extends DomainEvent<ListingLocatedPayload> {}

/** A host priced the nights from `from` up to the night before `to` at `nightlyPrice`, replacing any earlier season on them. */
export interface SeasonalPriceSetPayload extends ListingFactPayload {
  from: string;
  to: string;
  nightlyPrice: number;
}

export class SeasonalPriceSetEvent extends DomainEvent<SeasonalPriceSetPayload> {}

/** A host gave the nights from `from` up to the night before `to` back to the listing's nightly price. */
export interface SeasonalPricesClearedPayload extends ListingFactPayload {
  from: string;
  to: string;
}

export class SeasonalPricesClearedEvent extends DomainEvent<SeasonalPricesClearedPayload> {}

/** A host set the discounts of a listing: the weekly and the monthly percentage, each 0 until set. A quote given before keeps its own (ADR 20). */
export interface DiscountsSetPayload extends ListingFactPayload {
  weeklyPercent: number;
  monthlyPercent: number;
}

export class DiscountsSetEvent extends DomainEvent<DiscountsSetPayload> {}

/** A host set the booking window of a listing: the notice a stay needs and how far ahead it may start, in days. A quote given before keeps its own (ADR 21). */
export interface BookingWindowSetPayload extends ListingFactPayload {
  minNoticeDays: number;
  maxAdvanceDays: number;
}

export class BookingWindowSetEvent extends DomainEvent<BookingWindowSetPayload> {}

/** A host set the days of the week a stay of a listing may start on and end on (ADR 22). A quote given before keeps its own. */
export interface ArrivalDaysSetPayload extends ListingFactPayload {
  checkInDays: string[];
  checkOutDays: string[];
}

export class ArrivalDaysSetEvent extends DomainEvent<ArrivalDaysSetPayload> {}

/** A host moved a listing into an organisation: a listing is in one at most, and stays its host's listing (ADR 27). */
export interface ListingMovedToOrganisationPayload extends ListingFactPayload {
  organisationId: string;
}

export class ListingMovedToOrganisationEvent extends DomainEvent<ListingMovedToOrganisationPayload> {}
