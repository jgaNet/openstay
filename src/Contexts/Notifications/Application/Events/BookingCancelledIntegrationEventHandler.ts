import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingCancelledIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';

/**
 * The anti-corruption reaction to Booking's cancelled stay: the traveller is owed a notice when the platform cancelled it
 * (the stays of a suspended host, docs/adr/0012-a-booking-owes-its-host-one-notice-sent-until-accepted.md). A cancellation by
 * the traveller or by the host owes nothing here. Booking's payload is read here and nowhere else in this context.
 */
export class BookingCancelledIntegrationEventHandler extends EventHandler<BookingCancelledIntegrationEvent> {
  constructor(private readonly owing: NoticeOwing) {
    super();
  }

  async execute(event: BookingCancelledIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    if (event.payload.by !== 'platform') return Result.ok();

    const owed = await this.owing.owe({
      kind: 'booking-cancelled',
      accountId: event.payload.travellerId,
      bookingId: event.payload.bookingId,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
