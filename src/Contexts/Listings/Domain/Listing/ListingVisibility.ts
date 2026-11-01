import { ListingStatus } from './ListingStatus';

/**
 * Who may see a listing. A published one is seen by anyone, signed in or not; any other one (a draft,
 * a suspended, an archived) is seen by its host only, and to anyone else it does not exist.
 */
export function canBeSeenBy(listing: { status: ListingStatus; hostId: string }, callerId: string | undefined): boolean {
  return listing.status === ListingStatus.PUBLISHED || (callerId !== undefined && callerId === listing.hostId);
}
