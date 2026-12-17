import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { SetLocalTipsCommandEvent } from './SetLocalTipsCommandEvent';

/**
 * Writes the host's local tips on the listing, when its host or a manager of its organisation asks and it is not archived. Text of 1 to
 * 4,000 characters (InvalidLocalTips otherwise). The traveller of a paid booking reads them with the arrival instructions, from the day
 * before the arrival; they are not sent by email (feature local-tips).
 */
export class SetLocalTipsCommandHandler extends CommandHandler<SetLocalTipsCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: SetLocalTipsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const set = listing.setLocalTips(await callerOf(listing.organisationId, by.data, this.collaborators), payload.tips);
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
