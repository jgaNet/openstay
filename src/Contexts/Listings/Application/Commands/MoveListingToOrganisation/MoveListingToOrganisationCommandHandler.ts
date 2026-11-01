import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { MoveListingToOrganisationCommandEvent } from '@Contexts/Listings/Application/Commands/MoveListingToOrganisation/MoveListingToOrganisationCommandEvent';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { NotTheOrganisationOwner } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/**
 * A host moves a listing into an organisation. Accounts says whether the caller owns the organisation, through the port
 * Listings owns; the listing decides the move and refuses a second organisation (ADR 27).
 */
export class MoveListingToOrganisationCommandHandler extends CommandHandler<MoveListingToOrganisationCommandEvent> {
  constructor(
    private listings: IListings,
    private collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(
    { payload }: MoveListingToOrganisationCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const listing = await this.listings.load(payload.listingId);
    if (!listing || !isSeenBy(listing, caller.data.value)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const owns = await this.collaborators.ownsOrganisation({
      accountId: caller.data.value,
      organisationId: payload.organisationId,
    });
    if (!owns) return Result.fail(new NotTheOrganisationOwner());

    const moved = listing.moveToOrganisation({ actorId: caller.data.value, organisationId: payload.organisationId });
    if (moved.isFailure()) return moved;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing, context);

    return Result.ok();
  }
}
