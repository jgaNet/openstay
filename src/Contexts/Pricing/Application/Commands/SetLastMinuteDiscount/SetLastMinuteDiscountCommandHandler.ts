import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { LastMinuteDiscount } from '@Contexts/Pricing/Domain/ListingPrices/LastMinuteDiscount';
import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';
import { accessOf, pricesOf } from '@Contexts/Pricing/Application/ListingAccess';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';

import { SetLastMinuteDiscountCommandEvent } from './SetLastMinuteDiscountCommandEvent';

/**
 * Sets the last-minute discount of a listing, when its host (or a manager of its organisation) asks and it is not archived. The
 * discount is Pricing's: a stay priced from now on takes it, and a quote or a booking given before keeps what it showed.
 */
export class SetLastMinuteDiscountCommandHandler extends CommandHandler<SetLastMinuteDiscountCommandEvent> {
  constructor(
    private readonly prices: IListingPricesRepository,
    private readonly listings: IListingHosts,
  ) {
    super();
  }

  async execute({ payload }: SetLastMinuteDiscountCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Pricing');
    if (by.isFailure()) return by;

    const discount = LastMinuteDiscount.create({ withinDays: payload.withinDays, percent: payload.percent });
    if (discount.isFailure()) return discount;

    const facts = await this.listings.findListing(payload.listingId, by.data.value);
    if (!facts) return Result.fail(new NotFoundException('Pricing', 'Listing not found'));

    const prices = await pricesOf(this.prices, payload.listingId);
    const set = prices.setLastMinuteDiscount(accessOf(facts, by.data), discount.data);
    if (set.isFailure()) return set;

    const saved = await this.prices.save(prices);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(prices, context);
    return Result.ok();
  }
}
