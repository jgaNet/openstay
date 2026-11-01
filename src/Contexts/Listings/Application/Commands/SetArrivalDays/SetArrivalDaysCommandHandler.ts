import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ArrivalDays } from '@Contexts/Listings/Domain/Listing/ArrivalDays';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { loadListingOf } from '@Contexts/Listings/Application/Commands/loadListingOf';
import { SetArrivalDaysCommandEvent } from '@Contexts/Listings/Application/Commands/SetArrivalDays/SetArrivalDaysCommandEvent';

/**
 * The host of a listing sets its arrival days: the weekdays a stay may start on and may end on are checked, then the
 * listing is saved with them. The days are a term of the listing, so a quote already given keeps the ones it was given with.
 */
export class SetArrivalDaysCommandHandler extends CommandHandler<SetArrivalDaysCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: SetArrivalDaysCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const loaded = await loadListingOf(this.listings, this.collaborators, event.payload.id, caller.data.value);
    if (loaded.isFailure()) return loaded;

    const days = ArrivalDays.from({
      checkInDays: event.payload.checkInDays,
      checkOutDays: event.payload.checkOutDays,
    });
    if (days.isFailure()) return days;

    const listing = loaded.data;
    const set = listing.setArrivalDays(days.data);
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
