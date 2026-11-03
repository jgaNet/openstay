import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';
import { Season } from '@Contexts/Pricing/Domain/ListingPrices/SeasonalPrices';
import { accessOf, pricesOf } from '@Contexts/Pricing/Application/ListingAccess';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';

import { SetSeasonalPriceCommandEvent } from './SetSeasonalPriceCommandEvent';

/** Sets a season on the listing, when its host (or a manager of its organisation) asks and it is not archived: the nights it names take its price. */
export class SetSeasonalPriceCommandHandler extends CommandHandler<SetSeasonalPriceCommandEvent> {
  constructor(
    private readonly prices: IListingPricesRepository,
    private readonly listings: IListingHosts,
  ) {
    super();
  }

  async execute({ payload }: SetSeasonalPriceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Pricing');
    if (by.isFailure()) return by;

    const season = Season.create({ from: payload.from, to: payload.to, nightlyPrice: payload.nightlyPrice });
    if (season.isFailure()) return season;

    const facts = await this.listings.findListing(payload.listingId, by.data.value);
    if (!facts) return Result.fail(new NotFoundException('Pricing', 'Listing not found'));

    const prices = await pricesOf(this.prices, payload.listingId);
    const set = prices.setSeasonalPrice(accessOf(facts, by.data), season.data);
    if (set.isFailure()) return set;

    const saved = await this.prices.save(prices);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(prices, context);
    return Result.ok();
  }
}
