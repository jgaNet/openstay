import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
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
