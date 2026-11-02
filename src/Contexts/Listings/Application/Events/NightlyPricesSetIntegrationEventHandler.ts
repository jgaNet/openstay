import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { Id, IResult, Result } from '@Architecture/Domain';

import { NightlyPricesSetIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PricingIntegrationEvents';

import { seasonOfNight } from '@Contexts/Listings/Domain/Listing/Season';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { NoListingNamed } from '@Contexts/Listings/Domain/Listing/SeasonalPriceExceptions';

/**
 * Anti-corruption handler: the nightly prices Pricing set are the listing's seasons of one night each, which replace the
 * earlier seasons on those nights, as SetSeasonalPrice does. The listing is saved in the reaction's own transaction, so
 * its seasons are all replaced or none is (docs/adr/0047-bulk-nightly-prices.md).
 */
export class NightlyPricesSetIntegrationEventHandler extends EventHandler<NightlyPricesSetIntegrationEvent> {
  constructor(private readonly listings: IListingRepository) {
    super();
  }

  async execute(event: NightlyPricesSetIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { listingId, prices } = event.payload;
    const listing = await this.listings.findById(new Id(listingId));
    if (!listing) return Result.fail(new NoListingNamed());

    for (const { date, nightlyPrice } of prices) {
      const season = seasonOfNight(date, nightlyPrice);
      if (season.isFailure()) return season;

      const set = listing.setSeasonalPrice(season.data);
      if (set.isFailure()) return set;
    }

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    publishDomainEvents(listing, context);
    return Result.ok();
  }
}
