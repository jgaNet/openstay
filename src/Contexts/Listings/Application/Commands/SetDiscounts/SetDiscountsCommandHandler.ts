import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Discounts } from '@Contexts/Listings/Domain/Listing/Discounts';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { loadListingOf } from '@Contexts/Listings/Application/Commands/loadListingOf';
import { SetDiscountsCommandEvent } from '@Contexts/Listings/Application/Commands/SetDiscounts/SetDiscountsCommandEvent';

/**
 * The host of a listing sets its weekly and its monthly discount: the percentages are checked, then the listing is
 * saved with them. The discounts are terms of the listing, so a quote already given keeps the ones it was given with.
 */
export class SetDiscountsCommandHandler extends CommandHandler<SetDiscountsCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: SetDiscountsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const loaded = await loadListingOf(this.listings, this.collaborators, event.payload.id, caller.data.value);
    if (loaded.isFailure()) return loaded;

    const discounts = Discounts.from({
      weeklyPercent: event.payload.weeklyPercent,
      monthlyPercent: event.payload.monthlyPercent,
    });
    if (discounts.isFailure()) return discounts;

    const listing = loaded.data;
    const set = listing.setDiscounts(discounts.data);
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
