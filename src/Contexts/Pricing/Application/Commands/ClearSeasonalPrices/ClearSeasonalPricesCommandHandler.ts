import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';
import { NightRange } from '@Contexts/Pricing/Domain/ListingPrices/NightRange';
import { accessOf, pricesOf } from '@Contexts/Pricing/Application/ListingAccess';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';

import { ClearSeasonalPricesCommandEvent } from './ClearSeasonalPricesCommandEvent';

/** Clears a range of nights of the listing, when its host asks and it is not archived: those nights go back to its nightly price. */
export class ClearSeasonalPricesCommandHandler extends CommandHandler<ClearSeasonalPricesCommandEvent> {
  constructor(
    private readonly prices: IListingPricesRepository,
    private readonly listings: IListingHosts,
  ) {
    super();
  }

  async execute({ payload }: ClearSeasonalPricesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Pricing');
    if (by.isFailure()) return by;

    const range = NightRange.create({ from: payload.from, to: payload.to });
    if (range.isFailure()) return range;

    const facts = await this.listings.findListing(payload.listingId, by.data.value);
    if (!facts) return Result.fail(new NotFoundException('Pricing', 'Listing not found'));

    const prices = await pricesOf(this.prices, payload.listingId);
    const cleared = prices.clearSeasonalPrices(accessOf(facts, by.data), range.data);
    if (cleared.isFailure()) return cleared;

    const saved = await this.prices.save(prices);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(prices, context);
    return Result.ok();
  }
}
