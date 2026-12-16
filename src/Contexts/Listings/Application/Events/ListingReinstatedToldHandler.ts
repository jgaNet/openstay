import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ListingReinstatedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingIntegrationEvents';

import { ListingReinstatedEvent } from '@Contexts/Listings/Domain/Listing/ListingEvents';

/**
 * Tells the host of a listing an administrator reinstated, with the administrator's note (ADR 154): said as ListingReinstated, which
 * Notifications reads. A second subscriber to the fact the audit log reads too.
 */
export class ListingReinstatedToldHandler extends EventHandler<ListingReinstatedEvent> {
  async execute(event: ListingReinstatedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { listingId, hostId, title, note, at } = event.payload;
    publishIntegrationEvent(ListingReinstatedIntegrationEvent.set({ listingId, hostId, title, note, at }), context);
    return Result.ok();
  }
}
