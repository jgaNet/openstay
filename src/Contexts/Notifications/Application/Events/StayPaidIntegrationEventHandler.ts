import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { StayPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { ArrivalNoticeOwing } from '@Contexts/Notifications/Domain/ArrivalNotice/ArrivalNoticeOwing';

/**
 * The anti-corruption reaction to Booking's paid stay (ADR 118, ADR 121): the host of a stay paid by card is owed a notice that the
 * payment is received and when its payout is released at the latest, and its traveller one that their payment is confirmed. A stay the host declared paid directly owes nothing: the host knows. Booking's
 * payload is read here and nowhere else in this context.
 */
export class StayPaidIntegrationEventHandler extends EventHandler<StayPaidIntegrationEvent> {
  constructor(private readonly owing: ArrivalNoticeOwing) {
    super();
  }

  async execute(event: StayPaidIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    if (p.method !== 'card') return Result.ok();

    const owed = await this.owing.owe({
      kind: 'stay-paid',
      hostId: p.hostId,
      bookingId: p.bookingId,
      checkIn: p.checkIn,
      checkOut: p.checkOut,
      releasedBy: p.payoutReleasedBy ?? null,
      timeZone: p.timeZone ?? null,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);

    // A fact told before it carried the payment's time (ADR 121) confirms nothing to the traveller.
    if (!p.paidAt) return Result.ok();
    const confirmed = await this.owing.owe({
      kind: 'payment-confirmed',
      accountId: p.travellerId,
      bookingId: p.bookingId,
      amount: p.total,
      currency: p.currency,
      paidAt: p.paidAt,
      checkIn: p.checkIn,
      checkOut: p.checkOut,
      timeZone: p.timeZone ?? null,
    });
    if (confirmed.isFailure()) return confirmed;
    if (confirmed.data) publishDomainEvents(confirmed.data, context);
    return Result.ok();
  }
}
