import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IResult, Result } from '@Architecture/Domain';
import { ListingMovedToOrganisationIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingIntegrationEvents';

import { ListingMovedToOrganisationEvent } from '@Contexts/Listings/Domain/Listing/Events/ListingEvents';

/**
 * Tells the other contexts that a listing moved into an organisation, in the published words of the shared kernel (ADR 27).
 * The fact is made durable with the move and relayed after its commit, so Accounts hears of it once it is durable.
 */
export class PublishListingMovedToOrganisationHandler extends EventHandler<ListingMovedToOrganisationEvent> {
  async execute(event: ListingMovedToOrganisationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(
      ListingMovedToOrganisationIntegrationEvent.set({
        listingId: event.payload.listingId,
        organisationId: event.payload.organisationId,
      }),
      context,
    );
    return Result.ok();
  }
}
