import { DomainEvent } from '@Architecture/Domain';

/** A host created an organisation: the fact, with the owner it belongs to. */
export class OrganisationCreatedEvent extends DomainEvent<{ organisationId: string; ownerId: string }> {}
