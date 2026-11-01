import { ICollaborators, MemberPermission } from '@Contexts/Booking/Application/Ports/ICollaborators';

/**
 * The permission the caller holds over a listing as a member of the organisation it is in, read now, when the command or the
 * query runs (ADR 28). No listing, a listing in no organisation, and a caller who is no one signed in or no member, hold none.
 */
export async function permissionOver(
  listing: { organisationId: string | null } | null,
  accountId: string | undefined,
  collaborators: ICollaborators,
): Promise<MemberPermission | null> {
  if (listing === null || accountId === undefined || listing.organisationId === null) return null;
  return collaborators.permissionIn({ accountId, organisationId: listing.organisationId });
}
