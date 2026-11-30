import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { UnitDetachedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

/**
 * The reaction to Hotels' word that a unit was detached from its room type (ADR 109): the listing is searched on its own again, and
 * nothing else of it changes. A listing searched already — the same fact delivered twice — records nothing.
 */
export class UnitDetachedIntegrationEventHandler extends EventHandler<UnitDetachedIntegrationEvent> {
  constructor(private readonly listings: IListingRepository) {
    super();
  }

  async execute(event: UnitDetachedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const listing = await this.listings.findById(event.payload.listingId);
    if (!listing || !listing.relist()) return Result.ok();

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    publishDomainEvents(listing, context);
    return Result.ok();
  }
}
