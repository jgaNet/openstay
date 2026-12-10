import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { RoomTypePriceSetIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { pricesOf } from '@Contexts/Pricing/Application/ListingAccess';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { NightlyPrices } from '@Contexts/Pricing/Domain/ListingPrices/NightlyPrices';
import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';
import { DAY_MS, dayOf, parseDay } from '@Contexts/Pricing/Domain/Night';

/**
 * The reaction to Hotels' word that a room type's nightly price was set (the hotels storm): each unit named is a listing, and its nights
 * are priced as its host would price them through SetNightlyPrices — every night from today, as many as a change may name
 * (NightlyPrices.NIGHTS_MAX), at the type's price — under Pricing's own rules, which may refuse the change. A unit's listing that is
 * gone, archived, or priced in another currency than the type's is left as it is. Everything is saved in the reaction's transaction;
 * a unit whose nights already have that price — the same fact delivered twice — changes nothing and records nothing.
 */
export class RoomTypePriceSetIntegrationEventHandler extends EventHandler<RoomTypePriceSetIntegrationEvent> {
  constructor(
    private readonly prices: IListingPricesRepository,
    private readonly listings: IListingHosts,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: RoomTypePriceSetIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { unitIds, nightlyPrice, currency } = event.payload;
    const at = this.clock();
    const first = (parseDay(dayOf(at)) as Date).getTime();
    const nights = Array.from({ length: NightlyPrices.NIGHTS_MAX }, (_, i) => dayOf(new Date(first + i * DAY_MS)));
    const change = NightlyPrices.create(
      nights.map(date => ({ date, nightlyPrice })),
      at,
    );
    if (change.isFailure()) return change;

    for (const listingId of unitIds) {
      const facts = await this.listings.findListing(listingId, null);
      if (!facts || facts.archived || facts.currency !== currency) continue;

      const prices = await pricesOf(this.prices, listingId);
      if (nights.every(night => prices.seasonalPrices.priceOn(night, -1) === nightlyPrice)) continue;

      // As the listing's host: Hotels decided who may set the type's price; Pricing decides what a price is.
      const host = new Id(facts.hostId);
      const set = prices.setNightlyPrices(
        { hostId: host, by: { id: host, managesOrganisation: false }, archived: facts.archived, free: facts.free },
        change.data,
      );
      if (set.isFailure()) return set;

      const saved = await this.prices.save(prices);
      if (saved.isFailure()) return saved;
      publishDomainEvents(prices, context);
    }
    return Result.ok();
  }
}
