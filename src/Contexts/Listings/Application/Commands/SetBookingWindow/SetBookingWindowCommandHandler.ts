import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { BookingWindow } from '@Contexts/Listings/Domain/Listing/BookingWindow';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { loadListingOf } from '@Contexts/Listings/Application/Commands/loadListingOf';
import { SetBookingWindowCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingWindow/SetBookingWindowCommandEvent';

/**
 * The host of a listing sets its booking window: the notice and the advance are checked, then the listing is saved
 * with them. The window is a term of the listing, so a quote already given keeps the one it was given with.
 */
export class SetBookingWindowCommandHandler extends CommandHandler<SetBookingWindowCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: SetBookingWindowCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const loaded = await loadListingOf(this.listings, this.collaborators, event.payload.id, caller.data.value);
    if (loaded.isFailure()) return loaded;

    const window = BookingWindow.from({
      minNoticeDays: event.payload.minNoticeDays,
      maxAdvanceDays: event.payload.maxAdvanceDays,
    });
    if (window.isFailure()) return window;

    const listing = loaded.data;
    const set = listing.setBookingWindow(window.data);
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
