import { DomainEvent } from '@Architecture/Domain';

/** A host created an organisation: the fact, with the owner it belongs to. */
export class OrganisationCreatedEvent extends DomainEvent<{ organisationId: string; ownerId: string }> {}

/** The owner brought an account into an organisation, as a manager or a viewer: the fact. */
export class MemberAddedEvent extends DomainEvent<{ organisationId: string; accountId: string; permission: string }> {}

/** The owner changed what a member of an organisation may do: the fact, with the permission it now has. */
export class MemberPermissionChangedEvent extends DomainEvent<{
  organisationId: string;
  accountId: string;
  permission: string;
}> {}

/** The owner removed a member from an organisation: the fact. The member loses what it had at once. */
export class MemberRemovedEvent extends DomainEvent<{ organisationId: string; accountId: string }> {}
