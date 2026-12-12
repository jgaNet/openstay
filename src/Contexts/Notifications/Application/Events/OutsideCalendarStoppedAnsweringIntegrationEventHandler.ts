import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { OutsideCalendarStoppedAnsweringIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingCalendarIntegrationEvents';

import { OutsideCalendarNoticeOwing } from '@Contexts/Notifications/Domain/OutsideCalendarNotice/OutsideCalendarNoticeOwing';

/**
 * The anti-corruption reaction to Booking's outside calendar that stopped answering: the listing's host is owed the notice that tells them,
 * once per outage (the calendar-sync-health storm). Booking's payload is read here and nowhere else in this context.
 */
export class OutsideCalendarStoppedAnsweringIntegrationEventHandler extends EventHandler<OutsideCalendarStoppedAnsweringIntegrationEvent> {
  constructor(private readonly owing: OutsideCalendarNoticeOwing) {
    super();
  }

  async execute(
    event: OutsideCalendarStoppedAnsweringIntegrationEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const owed = await this.owing.owe({
      id: event.payload.id,
      kind: 'outside-calendar-stopped',
      hostId: event.payload.hostId,
      listingId: event.payload.listingId,
      url: event.payload.url,
      reason: event.payload.reason,
      lastAnsweredAt: event.payload.lastAnsweredAt,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
