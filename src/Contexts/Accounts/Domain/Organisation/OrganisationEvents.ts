import { DomainEvent } from '@Architecture/Domain';

/** A host created an organisation: the fact the Organisation aggregate records when it is created, with its owner. */
export class OrganisationCreatedEvent extends DomainEvent<{ organisationId: string; ownerId: string }> {}
