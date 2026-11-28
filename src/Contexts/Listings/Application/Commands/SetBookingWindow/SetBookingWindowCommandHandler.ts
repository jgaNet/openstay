import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { BookingWindow } from '@Contexts/Listings/Domain/Listing/BookingWindow';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { SetBookingWindowCommandEvent } from './SetBookingWindowCommandEvent';

/** Sets the booking window of the listing, when its host asks and it is not archived. */
export class SetBookingWindowCommandHandler extends CommandHandler<SetBookingWindowCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: SetBookingWindowCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const window = BookingWindow.create({
      minNoticeDays: payload.minNoticeDays,
      maxAdvanceDays: payload.maxAdvanceDays,
    });
    if (window.isFailure()) return window;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const set = listing.setBookingWindow(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      window.data,
    );
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
