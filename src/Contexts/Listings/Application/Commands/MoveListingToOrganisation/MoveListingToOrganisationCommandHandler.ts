import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ListingNotYours, NotTheOwnerOfOrganisation } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { loadListingOf } from '@Contexts/Listings/Application/Commands/loadListingOf';
import { MoveListingToOrganisationCommandEvent } from '@Contexts/Listings/Application/Commands/MoveListingToOrganisation/MoveListingToOrganisationCommandEvent';

/**
 * The host of a listing moves it into an organisation of which they are the owner. Only the host moves a listing: a manager
 * of the organisation may change it, but not move it. Accounts answers the ownership through the Collaborators port; the
 * listing checks that it belongs to no organisation yet, then the move is saved.
 */
export class MoveListingToOrganisationCommandHandler extends CommandHandler<MoveListingToOrganisationCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: MoveListingToOrganisationCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const loaded = await loadListingOf(this.listings, this.collaborators, event.payload.id, caller.data.value);
    if (loaded.isFailure()) return loaded;

    const listing = loaded.data;
    if (!listing.isHostedBy(caller.data.value))
      return Result.fail(new ListingNotYours({ listingId: listing.id.value }));

    const { organisationId } = event.payload;
    if (!(await this.collaborators.ownsOrganisation(caller.data.value, organisationId))) {
      return Result.fail(new NotTheOwnerOfOrganisation({ organisationId }));
    }

    const moved = listing.moveToOrganisation(organisationId);
    if (moved.isFailure()) return moved;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
