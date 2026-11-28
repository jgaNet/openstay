import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { NotYourOrganisation } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';

import { MoveListingToOrganisationCommandEvent } from './MoveListingToOrganisationCommandEvent';

/**
 * Moves a listing into an organisation. Accounts says whether the caller owns the organisation (Collaborators); the listing
 * decides the rest: that its caller is its host, that it is not archived, and that it belongs to no organisation yet.
 */
export class MoveListingToOrganisationCommandHandler extends CommandHandler<MoveListingToOrganisationCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(
    { payload }: MoveListingToOrganisationCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    if ((await this.collaborators.permissionIn(by.data.value, payload.organisationId)) !== 'owner') {
      return Result.fail(new NotYourOrganisation());
    }

    const moved = listing.moveToOrganisation(by.data, new Id(payload.organisationId));
    if (moved.isFailure()) return moved;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
