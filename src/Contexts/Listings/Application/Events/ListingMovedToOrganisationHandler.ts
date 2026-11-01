import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { ListingMovedToOrganisationIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingsIntegrationEvents';

import { ListingMovedToOrganisationEvent } from '@Contexts/Listings/Domain/Listing/Events/OrganisationEvents';

/** Tells other contexts, in the published language, that a listing was moved into an organisation; Listings knows nothing of who listens. */
export class ListingMovedToOrganisationHandler extends EventHandler<ListingMovedToOrganisationEvent> {
  async execute(event: ListingMovedToOrganisationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { listingId, organisationId } = event.payload;
    publishIntegrationEvent(ListingMovedToOrganisationIntegrationEvent.set({ listingId, organisationId }), context);
    return Result.ok();
  }
}
