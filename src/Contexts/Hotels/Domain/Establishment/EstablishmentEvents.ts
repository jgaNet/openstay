import { DomainEvent } from '@Architecture/Domain';

/** An organisation opened an establishment, a draft until it is published. */
export class EstablishmentOpenedEvent extends DomainEvent<{
  establishmentId: string;
  organisationId: string;
  openedBy: string;
  at: string;
}> {}

/** What an establishment says of itself changed: its name, description, address or reception hours. */
export class EstablishmentDescribedEvent extends DomainEvent<{ establishmentId: string; by: string; at: string }> {}

/** An establishment was published: anyone reads it, and its room types are searched. Publishing it again records nothing. */
export class EstablishmentPublishedEvent extends DomainEvent<{ establishmentId: string; by: string; at: string }> {}

/**
 * An establishment was placed on the map, or moved: its point, and the units of every room type of it when it was placed, each a
 * listing placed at the same point. Placing it again at the same point records nothing.
 */
export class EstablishmentLocatedEvent extends DomainEvent<{
  establishmentId: string;
  unitIds: string[];
  latitude: number;
  longitude: number;
  by: string;
  at: string;
}> {}

/** An establishment's description was written in a language (the hotel-translations storm); in its own language, its own text. */
export class EstablishmentTranslatedEvent extends DomainEvent<{
  establishmentId: string;
  language: string;
  by: string;
  at: string;
}> {}
