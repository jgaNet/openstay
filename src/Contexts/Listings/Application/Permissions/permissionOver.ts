import { ICollaborators, MemberPermission } from '@Contexts/Listings/Application/Ports/ICollaborators';

/**
 * The permission the caller holds over a listing as a member of the organisation it is in, read now, when the command or the
 * query runs (ADR 28). A listing in no organisation has none, and so has a caller who is no one signed in, or no member of its
 * organisation.
 */
export async function permissionOver(
  listing: { organisationId: string | null },
  accountId: string | undefined,
  collaborators: ICollaborators,
): Promise<MemberPermission | null> {
  if (accountId === undefined || listing.organisationId === null) return null;
  return collaborators.permissionIn({ accountId, organisationId: listing.organisationId });
}
