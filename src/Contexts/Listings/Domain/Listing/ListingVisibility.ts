import { ListingStatus } from './ListingStatus';

/**
 * Who may see a listing. A published one is seen by anyone, signed in or not; any other one (a draft, a suspended, an
 * archived) is seen by its host, and by the members of the organisation it is in, and to anyone else it does not exist.
 * `memberOfItsOrganisation` is read from Accounts when the query runs: a viewer reads what a manager reads (ADR 27).
 */
export function canBeSeenBy(
  listing: { status: ListingStatus; hostId: string },
  callerId: string | undefined,
  memberOfItsOrganisation: boolean,
): boolean {
  return (
    listing.status === ListingStatus.PUBLISHED ||
    (callerId !== undefined && (callerId === listing.hostId || memberOfItsOrganisation))
  );
}
