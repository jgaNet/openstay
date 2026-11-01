import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ArrivalDays } from '@Contexts/Listings/Domain/Listing/ArrivalDays';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

import { SetArrivalDaysCommandEvent } from './SetArrivalDaysCommandEvent';

/** Sets the days a stay may start on and end on, when the listing's host asks and it is not archived. */
export class SetArrivalDaysCommandHandler extends CommandHandler<SetArrivalDaysCommandEvent> {
  constructor(private readonly listings: IListingRepository) {
    super();
  }

  async execute({ payload }: SetArrivalDaysCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const days = ArrivalDays.create({ checkInDays: payload.checkInDays, checkOutDays: payload.checkOutDays });
    if (days.isFailure()) return days;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const set = listing.setArrivalDays(by.data, days.data);
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
