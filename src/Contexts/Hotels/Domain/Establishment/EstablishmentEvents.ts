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
