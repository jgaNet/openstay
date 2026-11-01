import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Discounts } from '@Contexts/Listings/Domain/Listing/Discounts';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

import { SetDiscountsCommandEvent } from './SetDiscountsCommandEvent';

/** Sets the weekly and the monthly discounts of the listing, when its host asks and it is not archived. */
export class SetDiscountsCommandHandler extends CommandHandler<SetDiscountsCommandEvent> {
  constructor(private readonly listings: IListingRepository) {
    super();
  }

  async execute({ payload }: SetDiscountsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const discounts = Discounts.create({
      weeklyPercent: payload.weeklyPercent,
      monthlyPercent: payload.monthlyPercent,
    });
    if (discounts.isFailure()) return discounts;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const set = listing.setDiscounts(by.data, discounts.data);
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
