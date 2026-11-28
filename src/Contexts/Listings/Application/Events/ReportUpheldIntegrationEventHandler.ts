import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ReportUpheldIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

/**
 * The reaction to Moderation's word that a report was upheld (ADR 67): a listing upheld is suspended by moderation, in the same
 * transaction as the suspension is saved. A report about a message or a review is another context's; a listing already suspended
 * by moderation, or archived, is left as it is, so a fact delivered twice changes nothing the second time.
 */
export class ReportUpheldIntegrationEventHandler extends EventHandler<ReportUpheldIntegrationEvent> {
  constructor(private readonly listings: IListingRepository) {
    super();
  }

  async execute(event: ReportUpheldIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    if (event.payload.kind !== 'listing') return Result.ok();

    const listing = await this.listings.findById(event.payload.subjectId);
    if (!listing) return Result.ok();

    if (!listing.suspendByModeration()) return Result.ok();

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    publishDomainEvents(listing, context);
    return Result.ok();
  }
}
