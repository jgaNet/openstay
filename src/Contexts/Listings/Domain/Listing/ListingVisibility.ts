import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/**
 * Who sees a listing: anyone, signed in or not, when it is published; a draft, a suspended or an
 * archived one only its host. To anyone else it does not exist. The rule is a fact about the listing
 * and its caller, so the aggregate and the read side both ask it, in this one place.
 */
export function seenBy(
  { hostId, status }: { hostId: string; status: ListingStatus },
  callerId: string | undefined,
): boolean {
  return status === ListingStatus.PUBLISHED || (callerId !== undefined && callerId === hostId);
}
