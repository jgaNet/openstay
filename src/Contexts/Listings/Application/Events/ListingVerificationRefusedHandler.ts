import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { ListingVerificationRefusedEvent } from '@Contexts/Listings/Domain/Listing/ListingEvents';

/**
 * Tells the audit log (Backoffice, feature 67) that an administrator refused a listing's verification request, in the words of the
 * shared contract: `listing-verification-refused`, about the listing, with the reason the host reads as the note and the time of the
 * decision. It is published through the outbox, in the same transaction as the refusal, so the entry exists exactly when the refusal
 * does (ADR 70), as `ListingVerifiedHandler` does for a verification (ADR 73).
 */
export class ListingVerificationRefusedHandler extends EventHandler<ListingVerificationRefusedEvent> {
  async execute(event: ListingVerificationRefusedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { listingId, reason, adminId, at } = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'listing-verification-refused',
        subjectId: listingId,
        adminId,
        note: reason,
        at,
      }),
      context,
    );
    return Result.ok();
  }
}
