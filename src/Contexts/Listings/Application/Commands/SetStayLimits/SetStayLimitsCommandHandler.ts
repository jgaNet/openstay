import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { StayLimits } from '@Contexts/Listings/Domain/Listing/StayLimits';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { SetStayLimitsCommandEvent } from './SetStayLimitsCommandEvent';

/** Sets how short and how long a stay the listing takes, when its host asks and it is not archived. */
export class SetStayLimitsCommandHandler extends CommandHandler<SetStayLimitsCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: SetStayLimitsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const limits = StayLimits.create({ minNights: payload.minNights, maxNights: payload.maxNights });
    if (limits.isFailure()) return limits;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const set = listing.setStayLimits(await callerOf(listing.organisationId, by.data, this.collaborators), limits.data);
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
