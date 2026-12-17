import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ListingReinstatedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingIntegrationEvents';

import { ModerationNoticeOwing } from '@Contexts/Notifications/Domain/ModerationNotice/ModerationNoticeOwing';

/**
 * The anti-corruption reaction to Listings' word that an administrator reinstated a listing (ADR 154): its host is owed a notice, with
 * the note. Listings' payload is read here and nowhere else in this context.
 */
export class ListingReinstatedIntegrationEventHandler extends EventHandler<ListingReinstatedIntegrationEvent> {
  constructor(private readonly owing: ModerationNoticeOwing) {
    super();
  }

  async execute(event: ListingReinstatedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { listingId, hostId, title, note, at } = event.payload;
    const owed = await this.owing.oweSuspension({
      id: `listing-reinstated-${listingId}-${at}`,
      kind: 'listing-reinstated',
      hostId,
      listingId,
      title,
      note,
      at,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
