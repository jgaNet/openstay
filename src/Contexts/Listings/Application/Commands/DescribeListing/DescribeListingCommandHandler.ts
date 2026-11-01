import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { DescribeListingCommandEvent } from '@Contexts/Listings/Application/Commands/DescribeListing/DescribeListingCommandEvent';
import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { permissionOver } from '@Contexts/Listings/Application/Permissions/permissionOver';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/** A host replaces every field of a listing, until it is archived. A listing its caller cannot see does not exist. */
export class DescribeListingCommandHandler extends CommandHandler<DescribeListingCommandEvent> {
  constructor(
    private listings: IListings,
    private collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: DescribeListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const listing = await this.listings.load(payload.listingId);
    const permission = listing ? await permissionOver(listing, caller.data.value, this.collaborators) : null;
    if (!listing || !isSeenBy(listing, caller.data.value, permission !== null)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const description = ListingDescription.create(payload);
    if (description.isFailure()) return description;

    const described = listing.describe({
      actorId: caller.data.value,
      actsForHost: permission === 'manager',
      description: description.data,
    });
    if (described.isFailure()) return described;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing, context);

    return Result.ok();
  }
}
