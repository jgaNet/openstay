import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { StayLimits } from '@Contexts/Listings/Domain/Listing/StayLimits';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { loadListingOf } from '@Contexts/Listings/Application/Commands/loadListingOf';
import { SetStayLimitsCommandEvent } from '@Contexts/Listings/Application/Commands/SetStayLimits/SetStayLimitsCommandEvent';

/** The host of a listing sets its shortest and longest stay: the limits are checked, then saved with what changed. */
export class SetStayLimitsCommandHandler extends CommandHandler<SetStayLimitsCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: SetStayLimitsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const loaded = await loadListingOf(this.listings, this.collaborators, event.payload.id, caller.data.value);
    if (loaded.isFailure()) return loaded;

    const limits = StayLimits.from({ minNights: event.payload.minNights, maxNights: event.payload.maxNights });
    if (limits.isFailure()) return limits;

    const listing = loaded.data;
    const changed = listing.setStayLimits(limits.data);
    if (changed.isFailure()) return changed;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
