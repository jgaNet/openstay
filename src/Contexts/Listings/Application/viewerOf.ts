import { Viewer } from '@Contexts/Listings/Domain/Listing/ListingVisibility';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';

/**
 * Who asks, as the read side needs it: the account, when there is one, and the organisations it is a member of, read now.
 * An anonymous caller has no membership.
 */
export async function viewerOf(collaborators: ICollaborators, accountId: string | undefined): Promise<Viewer> {
  if (!accountId) return { id: undefined, memberOf: [] };
  return { id: accountId, memberOf: await collaborators.organisationsOf(accountId) };
}
