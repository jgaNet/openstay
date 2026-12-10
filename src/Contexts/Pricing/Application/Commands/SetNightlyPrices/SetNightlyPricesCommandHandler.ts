import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';
import { NightlyPrices } from '@Contexts/Pricing/Domain/ListingPrices/NightlyPrices';
import { accessOf, pricesOf } from '@Contexts/Pricing/Application/ListingAccess';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';

import { SetNightlyPricesCommandEvent } from './SetNightlyPricesCommandEvent';

/**
 * Sets the nightly price of many nights of a listing in one request, as its host or a manager of its organisation. The nights
 * are checked whole first: one that is past, given twice, or priced below the floor refuses the request, and nothing is saved.
 * Then the listing is read and the change made on its prices in one aggregate, saved with its version check, so a concurrent
 * change is refused and the base handler re-reads and re-decides. A night that is not given keeps the price it had.
 */
export class SetNightlyPricesCommandHandler extends CommandHandler<SetNightlyPricesCommandEvent> {
  constructor(
    private readonly prices: IListingPricesRepository,
    private readonly listings: IListingHosts,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: SetNightlyPricesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Pricing');
    if (by.isFailure()) return by;

    const nights = NightlyPrices.create(payload.prices, this.clock());
    if (nights.isFailure()) return nights;

    const facts = await this.listings.findListing(payload.listingId, by.data.value);
    if (!facts) return Result.fail(new NotFoundException('Pricing', 'Listing not found'));

    const prices = await pricesOf(this.prices, payload.listingId);
    const set = prices.setNightlyPrices(accessOf(facts, by.data), nights.data);
    if (set.isFailure()) return set;

    const saved = await this.prices.save(prices);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(prices, context);
    return Result.ok();
  }
}
