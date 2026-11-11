import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { ListingReinstatedEvent } from '@Contexts/Listings/Domain/Listing/ListingEvents';

/**
 * Tells the audit log (Backoffice, feature 67) that an administrator reinstated a listing, in the words of the shared contract:
 * `listing-reinstated`, about the listing, with the administrator's note and the time of the decision. It is published through the
 * outbox, in the same transaction as the reaction's own work, so the entry exists exactly when the reinstatement does.
 */
export class ListingReinstatedHandler extends EventHandler<ListingReinstatedEvent> {
  async execute(event: ListingReinstatedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { listingId, note, adminId, at } = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'listing-reinstated',
        subjectId: listingId,
        adminId,
        note,
        at,
      }),
      context,
    );
    return Result.ok();
  }
}
