import { DomainEvent } from '@Architecture/Domain';

/** A host created an organisation: its owner is the host who created it. */
export interface OrganisationCreatedPayload {
  organisationId: string;
  ownerId: string;
}

export class OrganisationCreatedEvent extends DomainEvent<OrganisationCreatedPayload> {}
