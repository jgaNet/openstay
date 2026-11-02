import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingNotYours } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';

/**
 * Loads the listing a caller may change: it must exist and be seen by the caller, and the caller must be its host or a
 * manager of its organisation. The caller's access to that organisation is read now, from Accounts, through the
 * Collaborators port. A listing the caller does not see is not found, whatever the reason.
 */
export async function loadListingOf(
  listings: IListingRepository,
  collaborators: ICollaborators,
  id: string,
  callerId: string,
): Promise<IResult<Listing>> {
  const listing = await listings.findById(new Id(id));
  if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found', { id }));

  const access =
    listing.organisationId === undefined ? undefined : await collaborators.accessIn(callerId, listing.organisationId);

  const allowed = listing.authorize(callerId, access);
  if (allowed.isFailure()) return allowed;

  return Result.ok(listing);
}

/**
 * Loads the listing a caller changes as its host: the same as loadListingOf, but a manager of the listing's organisation is
 * refused as not theirs. The routes under /hosts/me change several of the host's own listings at once, so they reach only
 * what the caller hosts; a manager changes an organisation's listing one at a time, through its own route.
 */
export async function loadHostedListingOf(
  listings: IListingRepository,
  id: string,
  callerId: string,
): Promise<IResult<Listing>> {
  const listing = await listings.findById(new Id(id));
  if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found', { id }));

  if (listing.hostId !== callerId) {
    const allowed = listing.authorize(callerId, undefined);
    if (allowed.isFailure()) return allowed;
    return Result.fail(new ListingNotYours({ listingId: id }));
  }

  return Result.ok(listing);
}
