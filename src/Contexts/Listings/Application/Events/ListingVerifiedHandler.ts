import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { ListingVerifiedEvent } from '@Contexts/Listings/Domain/Listing/ListingEvents';

/**
 * Tells the audit log (Backoffice, feature 67) that an administrator verified a listing, in the words of the shared contract:
 * `listing-verified`, about the listing, with the note that says what was checked and the time of the decision. It is published
 * through the outbox, in the same transaction as the verification, so the entry exists exactly when the verification does (ADR 70).
 */
export class ListingVerifiedHandler extends EventHandler<ListingVerifiedEvent> {
  async execute(event: ListingVerifiedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { listingId, note, adminId, at } = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'listing-verified',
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
