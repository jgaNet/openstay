import { shareOneCurrency } from '@Contexts/Pricing/Domain/ListingPrices/OneCurrency';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';
import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';
import { Season } from '@Contexts/Pricing/Domain/ListingPrices/SeasonalPrices';
import { NoListingNamed } from '@Contexts/Pricing/Domain/ListingPrices/PricingExceptions';
import { accessOf, pricesOf } from '@Contexts/Pricing/Application/ListingAccess';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';

import { SetSeasonalPriceInListingsCommandEvent } from './SetSeasonalPriceInListingsCommandEvent';

/**
 * Sets the same season on several listings of the caller's own, as their host, in one request. A manager of the
 * organisation a listing is in does not set it through this command: it sets it on each listing through the listing's own
 * route. Every listing named is asked first: one that does not exist, that the caller does not host or that is archived
 * refuses the whole request, and nothing is saved. Otherwise every listing is saved in the one transaction, each with its
 * version check, so a concurrent change to one of them is refused and the base handler re-reads and re-decides. A listing
 * named twice takes the season once.
 */
export class SetSeasonalPriceInListingsCommandHandler extends CommandHandler<SetSeasonalPriceInListingsCommandEvent> {
  constructor(
    private readonly prices: IListingPricesRepository,
    private readonly listings: IListingHosts,
  ) {
    super();
  }

  async execute(
    { payload }: SetSeasonalPriceInListingsCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Pricing');
    if (by.isFailure()) return by;

    const season = Season.create({ from: payload.from, to: payload.to, nightlyPrice: payload.nightlyPrice });
    if (season.isFailure()) return season;

    const listingIds = [...new Set(payload.listingIds)];
    if (listingIds.length === 0) return Result.fail(new NoListingNamed());

    const changed: ListingPrices[] = [];
    const currencies: string[] = [];
    for (const listingId of listingIds) {
      const facts = await this.listings.findListing(listingId, by.data.value);
      if (!facts) return Result.fail(new NotFoundException('Pricing', 'Listing not found'));
      currencies.push(facts.currency);

      // The host alone: a manager of the listing's organisation is not the host, and the listing refuses it as such.
      const prices = await pricesOf(this.prices, listingId);
      const set = prices.setSeasonalPrice(accessOf(facts, by.data, { hostOnly: true }), season.data);
      if (set.isFailure()) return set;
      changed.push(prices);
    }

    // One season, one price: the listings must share one currency, or none of them changes (ADR 86).
    const shared = shareOneCurrency(currencies);
    if (shared.isFailure()) return shared;

    for (const prices of changed) {
      const saved = await this.prices.save(prices);
      if (saved.isFailure()) return saved;
    }

    changed.forEach(prices => this.publishDomainEvents(prices, context));
    return Result.ok();
  }
}
