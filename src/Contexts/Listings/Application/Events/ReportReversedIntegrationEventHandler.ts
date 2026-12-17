import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ReportReversedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

/**
 * The reaction to Moderation's word that an upheld decision was reversed on appeal (ADR 154): a listing it suspended by moderation is
 * published again, as a reinstatement makes it. A subject that is not a listing is another context's; a listing no longer suspended by
 * moderation is left as it is, so a fact delivered twice changes nothing the second time.
 */
export class ReportReversedIntegrationEventHandler extends EventHandler<ReportReversedIntegrationEvent> {
  constructor(private readonly listings: IListingRepository) {
    super();
  }

  async execute(event: ReportReversedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    if (event.payload.kind !== 'listing') return Result.ok();

    const listing = await this.listings.findById(event.payload.subjectId);
    if (!listing) return Result.ok();

    if (!listing.liftModerationSuspension()) return Result.ok();

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    publishDomainEvents(listing, context);
    return Result.ok();
  }
}
