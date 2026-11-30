import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { UnitAttachedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

/**
 * The reaction to Hotels' word that a listing became a unit of a room type (ADR 109): the listing is kept out of the search on its own,
 * and nothing else of it changes. A listing already out of the search — the same fact delivered twice — records nothing.
 */
export class UnitAttachedIntegrationEventHandler extends EventHandler<UnitAttachedIntegrationEvent> {
  constructor(private readonly listings: IListingRepository) {
    super();
  }

  async execute(event: UnitAttachedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const listing = await this.listings.findById(event.payload.listingId);
    if (!listing || !listing.unlist()) return Result.ok();

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    publishDomainEvents(listing, context);
    return Result.ok();
  }
}
