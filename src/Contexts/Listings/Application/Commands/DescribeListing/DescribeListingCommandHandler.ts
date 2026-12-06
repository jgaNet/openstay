import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { Rooms } from '@Contexts/Listings/Domain/Listing/Rooms';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { DescribeListingCommandEvent } from './DescribeListingCommandEvent';

/** Replaces the description of a listing, when its host asks and it is not archived. */
export class DescribeListingCommandHandler extends CommandHandler<DescribeListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: DescribeListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const description = ListingDescription.create(payload);
    if (description.isFailure()) return description;

    const rooms = Rooms.create(payload);
    if (rooms.isFailure()) return rooms;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const described = listing.describe(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      description.data,
      { text: payload.description, rooms: rooms.data },
    );
    if (described.isFailure()) return described;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
