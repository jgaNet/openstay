import { DomainEvent } from '@Architecture/Domain';

/** A room type was added to an establishment, with no unit yet. */
export class RoomTypeAddedEvent extends DomainEvent<{
  roomTypeId: string;
  establishmentId: string;
  by: string;
  at: string;
}> {}

/**
 * What a room type says of itself changed: its name, description or capacity, said with the listing ids of its units when it was
 * described (`unitIds`), each of which is described the same way (the room-type-description storm).
 */
export class RoomTypeDescribedEvent extends DomainEvent<{
  roomTypeId: string;
  establishmentId: string;
  unitIds: string[];
  name: string;
  description: string;
  capacity: number;
  by: string;
  at: string;
}> {}

/** The nightly price of a room type was set: the price of a night of each of its units, the listings named. */
export class RoomTypePriceSetEvent extends DomainEvent<{
  roomTypeId: string;
  unitIds: string[];
  nightlyPrice: number;
  currency: string;
  at: string;
}> {}

/**
 * Units were added to a room type in a batch: one listing per unit, born with the id named here, with the type's text, capacity and
 * price and the establishment's place, currency, organisation and owner, and its point on the map when it has one (`location`).
 */
export class UnitsAddedEvent extends DomainEvent<{
  roomTypeId: string;
  establishmentId: string;
  organisationId: string;
  hostId: string;
  addedBy: string;
  unitIds: string[];
  title: string;
  description: string;
  language: string | null;
  translations: { language: string; name: string; description: string }[];
  capacity: number;
  nightlyPrice: number;
  currency: string;
  city: string;
  country: string;
  location: { latitude: number; longitude: number } | null;
  at: string;
}> {}

/**
 * A listing the organisation had was attached to the room type as one of its units, to be placed at the establishment's point on the
 * map when it has one (`location`).
 */
export class UnitAttachedEvent extends DomainEvent<{
  roomTypeId: string;
  listingId: string;
  location: { latitude: number; longitude: number } | null;
  by: string;
  at: string;
}> {}

/** A unit was detached from its room type: its listing is a listing on its own again. */
export class UnitDetachedEvent extends DomainEvent<{ roomTypeId: string; listingId: string; by: string; at: string }> {}

/** A few units of the room type, free on every night when chosen, were blocked for the nights from `from` up to the night before `to`. */
export class UnitsBlockedEvent extends DomainEvent<{
  roomTypeId: string;
  unitIds: string[];
  from: string;
  to: string;
  by: string;
  at: string;
}> {}

/**
 * A room type was written in a language (the hotel-translations storm): its name and description there, and the units it has now, each
 * a listing written the same way. In the type's own language, they are its own text. The same text again records nothing.
 */
export class RoomTypeTranslatedEvent extends DomainEvent<{
  roomTypeId: string;
  establishmentId: string;
  unitIds: string[];
  language: string;
  name: string;
  description: string;
  by: string;
  at: string;
}> {}
