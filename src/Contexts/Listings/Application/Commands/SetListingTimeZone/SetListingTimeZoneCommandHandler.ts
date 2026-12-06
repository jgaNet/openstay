import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { SetListingTimeZoneCommandEvent } from './SetListingTimeZoneCommandEvent';

/**
 * Sets the time zone the listing's times are read in, when its host or a manager of its organisation asks and it is not archived. A
 * name the tz database does not know is refused (InvalidTimeZone). Until it is set, the listing reads its country's main zone.
 */
export class SetListingTimeZoneCommandHandler extends CommandHandler<SetListingTimeZoneCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: SetListingTimeZoneCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const set = listing.setTimeZone(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      payload.timeZone,
    );
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
