import { DomainEvent } from '@Architecture/Domain';

import { OrganisationPermission } from '@Contexts/Accounts/Domain/Organisation/OrganisationPermission';

/** A host created an organisation: its owner is the host who created it. */
export interface OrganisationCreatedPayload {
  organisationId: string;
  ownerId: string;
}

export class OrganisationCreatedEvent extends DomainEvent<OrganisationCreatedPayload> {}

/** The owner brought an account into the organisation, as a manager or a viewer (ADR 28). */
export interface MemberAddedPayload {
  organisationId: string;
  accountId: string;
  permission: OrganisationPermission;
}

export class MemberAddedEvent extends DomainEvent<MemberAddedPayload> {}

/** The owner changed the permission of a member already in the organisation. */
export class MemberPermissionChangedEvent extends DomainEvent<MemberAddedPayload> {}

/** The owner removed a member from the organisation: what the member held in it is gone at once. */
export interface MemberRemovedPayload {
  organisationId: string;
  accountId: string;
}

export class MemberRemovedEvent extends DomainEvent<MemberRemovedPayload> {}
