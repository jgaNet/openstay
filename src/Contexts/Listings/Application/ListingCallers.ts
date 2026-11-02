import { Id } from '@Architecture/Domain';
import { ListingCaller } from '@SharedKernel/Domain';

import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';

/**
 * Who acts on a listing as `by`: the account, and whether it owns or manages the organisation the listing is in. The answer
 * is read from Collaborators when the command runs (ADR 27); a listing in no organisation has no manager.
 */
export async function callerOf(
  organisationId: Id | null,
  by: Id,
  collaborators: ICollaborators,
): Promise<ListingCaller> {
  if (organisationId === null) return { id: by, managesOrganisation: false };

  const permission = await collaborators.permissionIn(by.value, organisationId.value);
  return { id: by, managesOrganisation: permission === 'owner' || permission === 'manager' };
}
