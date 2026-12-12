import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { RoomTypeRatesSetIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/RoomTypeIntegrationEvents';

import { pricesOf } from '@Contexts/Pricing/Application/ListingAccess';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { NightlyPrices } from '@Contexts/Pricing/Domain/ListingPrices/NightlyPrices';
import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';
import { dayOf } from '@Contexts/Pricing/Domain/Night';

/**
 * The reaction to Hotels' word that the channel manager priced some nights of a room type (the hotel-distribution storm): each unit named
 * is a listing, and its nights are priced as its host would price them through SetNightlyPrices, as the reaction to RoomTypePriceSet does —
 * the nights from today, in changes of at most NightlyPrices.NIGHTS_MAX nights — under Pricing's own rules. A unit's listing that is gone,
 * archived, or priced in another currency than the establishment's is left as it is; prices Pricing refuses are what the channel manager
 * sent, so they are logged and left out rather than tried again for ever. Everything is saved in the reaction's transaction; a unit whose
 * nights already have those prices — the same fact delivered twice — changes nothing and records nothing.
 */
export class RoomTypeRatesSetIntegrationEventHandler extends EventHandler<RoomTypeRatesSetIntegrationEvent> {
  constructor(
    private readonly prices: IListingPricesRepository,
    private readonly listings: IListingHosts,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: RoomTypeRatesSetIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { unitIds, currency } = event.payload;
    const at = this.clock();
    const today = dayOf(at);
    const nights = event.payload.nights
      .filter(night => night.date >= today)
      .map(night => ({ date: night.date, nightlyPrice: night.price }));

    const changes: NightlyPrices[] = [];
    for (let i = 0; i < nights.length; i += NightlyPrices.NIGHTS_MAX) {
      const change = NightlyPrices.create(nights.slice(i, i + NightlyPrices.NIGHTS_MAX), at);
      if (change.isFailure()) {
        context.logger?.warn(`Room type ${event.payload.roomTypeId} not priced: ${change.error.message}`, {
          traceId: context.traceId,
        });
        return Result.ok();
      }
      changes.push(change.data);
    }
    if (changes.length === 0) return Result.ok();

    for (const listingId of unitIds) {
      const facts = await this.listings.findListing(listingId, null);
      if (!facts || facts.archived || facts.currency !== currency) continue;

      const prices = await pricesOf(this.prices, listingId);
      if (nights.every(night => prices.seasonalPrices.priceOn(night.date, -1) === night.nightlyPrice)) continue;

      // As the listing's host: Hotels decided whose channel manager it is; Pricing decides what a price is.
      const host = new Id(facts.hostId);
      const access = {
        hostId: host,
        by: { id: host, managesOrganisation: false },
        archived: facts.archived,
        free: facts.free,
      };
      const refused = changes.map(change => prices.setNightlyPrices(access, change)).find(set => set.isFailure());
      if (refused?.isFailure()) {
        // A free listing, or one no longer its host's: nothing is priced; the same refusal holds for every change.
        context.logger?.warn(`Unit ${listingId} not priced: ${refused.error.message}`, { traceId: context.traceId });
        continue;
      }

      const saved = await this.prices.save(prices);
      if (saved.isFailure()) return saved;
      publishDomainEvents(prices, context);
    }
    return Result.ok();
  }
}
