import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { IListingTerms, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators, OrganisationAccess } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { NotTheHost } from '@Contexts/Booking/Domain/ListingCalendar/CalendarExceptions';

/** What the caller is to a listing: its host, a manager or a viewer of its organisation. Undefined for anyone else. */
export type ListingStanding = 'host' | OrganisationAccess;

/**
 * The caller's standing on a listing, read now: the host of it, or its organisation's access the caller holds there.
 * Accounts answers the access; the listing says which organisation it belongs to.
 */
export async function listingStandingOf(
  collaborators: ICollaborators,
  listing: ListingTerms,
  callerId: string,
): Promise<ListingStanding | undefined> {
  if (listing.hostId === callerId) return 'host';
  if (listing.organisationId === undefined) return undefined;
  return collaborators.accessIn(callerId, listing.organisationId);
}

/**
 * The listing, when the caller is its host or a manager of its organisation: only they change its calendar and decide its
 * bookings. A listing the caller does not see is not found; one they see but may not change is refused as not theirs.
 */
export async function requireManagerOf(
  listings: IListingTerms,
  collaborators: ICollaborators,
  listingId: string,
  callerId: string,
): Promise<IResult<ListingTerms>> {
  const listing = await listings.visibleTo(listingId, callerId);
  if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found', { id: listingId }));
  const standing = await listingStandingOf(collaborators, listing, callerId);
  if (standing !== 'host' && standing !== 'manager') return Result.fail(new NotTheHost({ listingId }));
  return Result.ok(listing);
}

/**
 * The listing, when the caller is its host: a manager of its organisation does not count. The routes under /hosts/me
 * change several of the host's own listings at once, so they reach only what the caller hosts; a manager changes an
 * organisation's listing one at a time, through its own route. A listing the caller does not see is not found; one they
 * see and do not host is refused as not theirs.
 */
export async function requireHostOf(
  listings: IListingTerms,
  listingId: string,
  callerId: string,
): Promise<IResult<ListingTerms>> {
  const listing = await listings.visibleTo(listingId, callerId);
  if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found', { id: listingId }));
  if (listing.hostId !== callerId) return Result.fail(new NotTheHost({ listingId }));
  return Result.ok(listing);
}

/**
 * The listing, when the caller reads it as its host, a manager or a viewer of its organisation. A listing the caller does
 * not see is not found; one they see without any of those standings is refused as not theirs.
 */
export async function requireReaderOf(
  listings: IListingTerms,
  collaborators: ICollaborators,
  listingId: string,
  callerId: string,
): Promise<IResult<ListingTerms>> {
  const listing = await listings.visibleTo(listingId, callerId);
  if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found', { id: listingId }));
  const standing = await listingStandingOf(collaborators, listing, callerId);
  if (standing === undefined) return Result.fail(new NotTheHost({ listingId }));
  return Result.ok(listing);
}
