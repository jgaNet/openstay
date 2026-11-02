import { DomainEvent } from '@Architecture/Domain';

import { Permission } from './Permission';

/** A host created an organisation: the fact the Organisation aggregate records when it is created, with its owner. */
export class OrganisationCreatedEvent extends DomainEvent<{ organisationId: string; ownerId: string }> {}

/** The owner brought an account into the organisation, as a manager or a viewer. */
export class MemberAddedEvent extends DomainEvent<{
  organisationId: string;
  accountId: string;
  permission: Permission;
}> {}

/** The owner changed the permission of a member it already had. */
export class MemberPermissionChangedEvent extends DomainEvent<{
  organisationId: string;
  accountId: string;
  permission: Permission;
}> {}

/** The owner removed a member: the account holds no permission in the organisation from now on. */
export class MemberRemovedEvent extends DomainEvent<{ organisationId: string; accountId: string }> {}
