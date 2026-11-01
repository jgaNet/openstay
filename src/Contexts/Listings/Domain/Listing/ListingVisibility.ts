import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/**
 * What a member of an organisation may do on its listings: a manager acts on them as their host does, a viewer reads them
 * and changes nothing. Accounts answers it; Listings reads it when a command or a query runs (docs/adr/0025-collaborators-and-permissions.md).
 */
export type OrganisationAccess = 'manager' | 'viewer';

/**
 * Who asks: the signed-in account, when there is one, and the organisations it is a member of, whatever its access. The
 * membership is read by the caller when the question is asked, so a removed member is not seen again at once.
 */
export interface Viewer {
  id: string | undefined;
  memberOf: readonly string[];
}

/**
 * Who sees a listing: anyone, signed in or not, when it is published; a draft, a suspended or an archived one its host and
 * the members of the organisation it belongs to. To anyone else it does not exist. The rule is a fact about the listing
 * and its caller, so the aggregate and the read side both ask it, in this one place.
 */
export function seenBy(
  { hostId, status, organisationId }: { hostId: string; status: ListingStatus; organisationId?: string | null },
  viewer: Viewer,
): boolean {
  if (status === ListingStatus.PUBLISHED) return true;
  if (viewer.id === undefined) return false;
  if (viewer.id === hostId) return true;
  return organisationId !== undefined && organisationId !== null && viewer.memberOf.includes(organisationId);
}
