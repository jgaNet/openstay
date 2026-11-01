import { DomainEvent } from '@Architecture/Domain';

/** A host moved one of their listings into an organisation: the fact, with the organisation it now belongs to. */
export class ListingMovedToOrganisationEvent extends DomainEvent<{
  listingId: string;
  hostId: string;
  organisationId: string;
}> {}
