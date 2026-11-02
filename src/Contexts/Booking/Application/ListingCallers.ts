import { Id } from '@Architecture/Domain';
import { ListingCaller } from '@SharedKernel/Domain';

import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';

/**
 * Who acts on a listing as `by`: the account, and whether it owns or manages the organisation the listing is in. Read from
 * Collaborators when the command or the query runs (ADR 27); a listing in no organisation has no manager.
 */
export async function callerOf(
  organisationId: string | null,
  by: Id,
  collaborators: ICollaborators,
): Promise<ListingCaller> {
  if (organisationId === null) return { id: by, managesOrganisation: false };

  const permission = await collaborators.permissionIn(by.value, organisationId);
  return { id: by, managesOrganisation: permission === 'owner' || permission === 'manager' };
}

/** Whether an account reads a listing's bookings and calendar through its organisation: an owner, a manager or a viewer. */
export async function readsThroughOrganisation(
  organisationId: string | null,
  accountId: string,
  collaborators: ICollaborators,
): Promise<boolean> {
  if (organisationId === null) return false;
  return (await collaborators.permissionIn(accountId, organisationId)) !== null;
}
