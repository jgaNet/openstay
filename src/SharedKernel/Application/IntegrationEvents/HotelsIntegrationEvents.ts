import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/** A point of the map, in degrees: a latitude from -90 to 90 and a longitude from -180 to 180. */
export interface HotelPoint {
  latitude: number;
  longitude: number;
}

/**
 * Units were added to a room type in a batch, as Hotels says it to Listings (ADR 109, the hotels storm). Each unit is an ordinary listing
 * born here: `unitIds` are the ids Hotels generated, one per unit, the ids the host was answered, and Listings drafts each listing on its
 * id, never on one of its own (DOMAIN-IDENTITY). `title`, `description`, `capacity` and `nightlyPrice` (in the minor unit of `currency`)
 * are the type's when the units were added; `city`, `country` (ISO 3166-1 alpha-2) and `currency` (ISO 4217) are the establishment's;
 * `hostId` is the owner of the establishment's organisation `organisationId`, the account every unit listing is hosted by, and `addedBy`
 * the account that asked. `at` is when they were added, in ISO 8601. `location` is the establishment's point on the map, in degrees,
 * when it has one (the establishment-location storm), and each unit is placed there; it is null or absent while the establishment has
 * none, and from a publisher that predates it. Delivery is at least once: a unit already drafted is drafted once.
 */
export interface UnitsAddedPayload {
  roomTypeId: string;
  establishmentId: string;
  organisationId: string;
  hostId: string;
  addedBy: string;
  unitIds: string[];
  title: string;
  description: string;
  /**
   * The language `title` and `description` are written in, a tag (`fr`, `en-GB`), which each unit listing takes as its own; null or
   * absent when the type was given none, and Listings then writes the units in the language of the account that added them.
   */
  language?: string | null;
  /**
   * The type's name and description in its other languages (ADR 126), each written on every unit as its host would translate it; absent
   * or empty when the type has none.
   */
  translations?: { language: string; name: string; description: string }[];
  capacity: number;
  nightlyPrice: number;
  currency: string;
  city: string;
  country: string;
  location?: HotelPoint | null;
  at: string;
}

export class UnitsAddedIntegrationEvent extends IntegrationEvent<UnitsAddedPayload> {}

/**
 * A listing the organisation already had was attached to a room type as one of its units (ADR 109): `listingId` is the listing's own id,
 * the thing announced, and Listings keeps it out of its search from then on. `at` is when, in ISO 8601. `location` is the
 * establishment's point on the map, in degrees, when it has one (the establishment-location storm), and the listing is placed there; it
 * is null or absent while the establishment has none. Delivery is at least once: a listing already out of the search stays out, one
 * already at the point stays there, and nothing is recorded again.
 */
export interface UnitAttachedPayload {
  roomTypeId: string;
  listingId: string;
  location?: HotelPoint | null;
  at: string;
}

export class UnitAttachedIntegrationEvent extends IntegrationEvent<UnitAttachedPayload> {}

/**
 * A unit was detached from its room type (ADR 109): `listingId` is the listing's id, and Listings searches it on its own again. `at` is
 * when, in ISO 8601. Delivery is at least once: a listing already searched stays so and nothing is recorded again.
 */
export interface UnitDetachedPayload {
  roomTypeId: string;
  listingId: string;
  at: string;
}

export class UnitDetachedIntegrationEvent extends IntegrationEvent<UnitDetachedPayload> {}

/**
 * The nightly price of a room type was set, as Hotels says it to Pricing (the hotels storm): `unitIds` are the listings of its units when
 * it was set, `nightlyPrice` is the price of a night of any of them in the minor unit of `currency`. Pricing prices each unit's nights as a
 * host would through SetNightlyPrices. `at` is when it was set, in ISO 8601. Delivery is at least once: the same prices set again change
 * nothing.
 */
export interface RoomTypePriceSetPayload {
  roomTypeId: string;
  unitIds: string[];
  nightlyPrice: number;
  currency: string;
  at: string;
}

export class RoomTypePriceSetIntegrationEvent extends IntegrationEvent<RoomTypePriceSetPayload> {}

/**
 * A few units of a room type were blocked for some nights, as Hotels says it to Booking (the hotels storm): `unitIds` are the listings
 * Hotels chose, each free on every night when it chose them, and the nights run from `from` up to the night before `to` (YYYY-MM-DD).
 * Booking blocks each calendar as a host would through BlockNights. `at` is when, in ISO 8601. Delivery is at least once: nights already
 * blocked stay blocked and nothing is recorded again.
 */
export interface UnitsBlockedPayload {
  roomTypeId: string;
  unitIds: string[];
  from: string;
  to: string;
  at: string;
}

export class UnitsBlockedIntegrationEvent extends IntegrationEvent<UnitsBlockedPayload> {}

/**
 * An establishment was placed on the map, or moved, as Hotels says it to Listings (the establishment-location storm): `establishmentId`
 * is the establishment's id, the thing announced, `latitude` and `longitude` its point in degrees, exact (a hotel's address is public),
 * and `unitIds` the listings of every unit of every room type of it when it was placed. Listings places each as its host would through
 * LocateListing. Delivery is at least once: a listing already at the point stays there and nothing is recorded again.
 */
export interface EstablishmentLocatedPayload {
  establishmentId: string;
  unitIds: string[];
  latitude: number;
  longitude: number;
}

export class EstablishmentLocatedIntegrationEvent extends IntegrationEvent<EstablishmentLocatedPayload> {}

/**
 * A room type was described again, as Hotels says it to Listings (the room-type-description storm): `roomTypeId` is the type's id, the
 * thing announced, `establishmentId` its establishment's, `unitIds` the listings of its units when it was described, and `name`,
 * `description` and `capacity` what it says of itself now. Listings describes each unit as its host would through DescribeListing and
 * TranslateListing: the name is its title, the description its text in its default language, the capacity its own; everything else of
 * the listing stays. Delivery is at least once: a unit whose words already are the type's records nothing.
 */
export interface RoomTypeDescribedPayload {
  roomTypeId: string;
  establishmentId: string;
  unitIds: string[];
  name: string;
  description: string;
  capacity: number;
}

export class RoomTypeDescribedIntegrationEvent extends IntegrationEvent<RoomTypeDescribedPayload> {}

/**
 * A room type was written in a language, as Hotels says it to Listings (the hotel-translations storm, ADR 126): `roomTypeId` is the
 * type's id, the thing announced, `unitIds` the listings of its units when it was written, `language` a tag (`fr`, `en-GB`), and `name`
 * and `description` its text there. Listings writes each unit in that language as its host would through TranslateListing: the name is
 * its title there, the description its text; in the listing's default language they are its own. `at` is when, in ISO 8601. Delivery is
 * at least once: a unit that already has that text in that language records nothing.
 */
export interface RoomTypeTranslatedPayload {
  roomTypeId: string;
  unitIds: string[];
  language: string;
  name: string;
  description: string;
  at: string;
}

export class RoomTypeTranslatedIntegrationEvent extends IntegrationEvent<RoomTypeTranslatedPayload> {}
