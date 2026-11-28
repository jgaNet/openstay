import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Discounts } from '@Contexts/Pricing/Domain/ListingPrices/Discounts';
import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';
import { accessOf, pricesOf } from '@Contexts/Pricing/Application/ListingAccess';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';

import { SetDiscountsCommandEvent } from './SetDiscountsCommandEvent';

/** Sets the weekly and the monthly discounts of the listing, when its host (or a manager of its organisation) asks and it is not archived. */
export class SetDiscountsCommandHandler extends CommandHandler<SetDiscountsCommandEvent> {
  constructor(
    private readonly prices: IListingPricesRepository,
    private readonly listings: IListingHosts,
  ) {
    super();
  }

  async execute({ payload }: SetDiscountsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Pricing');
    if (by.isFailure()) return by;

    const discounts = Discounts.create({
      weeklyPercent: payload.weeklyPercent,
      monthlyPercent: payload.monthlyPercent,
    });
    if (discounts.isFailure()) return discounts;

    const facts = await this.listings.findListing(payload.listingId, by.data.value);
    if (!facts) return Result.fail(new NotFoundException('Pricing', 'Listing not found'));

    const prices = await pricesOf(this.prices, payload.listingId);
    const set = prices.setDiscounts(accessOf(facts, by.data), discounts.data);
    if (set.isFailure()) return set;

    const saved = await this.prices.save(prices);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(prices, context);
    return Result.ok();
  }
}
