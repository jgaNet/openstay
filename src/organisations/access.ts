import type { Account } from '../accounts/account-store';
import type { Listing } from '../listings/listing';
import type { MemberRole } from './organisation';
import type { OrganisationStore } from './organisation-store';

/** How an account stands to a listing: its host, a manager or viewer of the organisation the listing is in, or none. */
export type Standing = 'host' | MemberRole | undefined;

/**
 * How `account` (undefined when nobody is signed in) stands to `listing`, read from the database each time, so that a
 * member removed, or made a viewer, loses what they lost at once. A listing in no organisation is its host's alone.
 */
export async function standingOn(
  listing: Listing,
  account: Account | undefined,
  organisations: OrganisationStore,
): Promise<Standing> {
  if (account === undefined) {
    return undefined;
  }
  if (listing.hostId === account.id) {
    return 'host';
  }
  if (listing.organisationId === null) {
    return undefined;
  }
  return organisations.memberRole(listing.organisationId, account.id);
}

/** Whether a standing may change the listing: its host, or a manager of its organisation. A viewer may not. */
export function mayManage(standing: Standing): boolean {
  return standing === 'host' || standing === 'manager';
}
