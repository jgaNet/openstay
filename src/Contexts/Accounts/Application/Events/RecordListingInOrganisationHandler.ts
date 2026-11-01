import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IResult, Result } from '@Architecture/Domain';
import { ListingMovedToOrganisationIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingIntegrationEvents';

import { IOrganisationListings } from '@Contexts/Accounts/Application/Ports/IOrganisationListings';

/**
 * Records a listing in the organisation Listings says it moved into (ADR 27). The reaction runs in its own transaction; the
 * record is keyed by the listing, so a fact delivered again changes nothing.
 */
export class RecordListingInOrganisationHandler extends EventHandler<ListingMovedToOrganisationIntegrationEvent> {
  constructor(private listings: IOrganisationListings) {
    super();
  }

  async execute(
    event: ListingMovedToOrganisationIntegrationEvent,
    _context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    await this.listings.add({ organisationId: event.payload.organisationId, listingId: event.payload.listingId });
    return Result.ok();
  }
}
