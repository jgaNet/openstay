import { EventHandler } from '@Architecture/Application/EventHandler';
import { IResult, Result } from '@Architecture/Domain';

import { IPayments } from '@Contexts/Payments/Application/Ports/IPayments';
import { BookingDatesChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

/**
 * A booking moved to other dates while its payment is not under way: the payment keeps the stay's first night, from which its host is
 * paid (ADR 37). A booking with no payment yet, or one whose payment is under way or paid, is no change.
 */
export class RecordBookingDatesHandler extends EventHandler<BookingDatesChangedIntegrationEvent> {
  constructor(private payments: IPayments) {
    super();
  }

  async execute(event: BookingDatesChangedIntegrationEvent): Promise<IResult<unknown>> {
    const payment = await this.payments.loadForBooking(event.payload.bookingId);
    if (!payment) return Result.ok();

    const moved = payment.datesChanged({ checkIn: event.payload.checkIn });
    if (moved.isFailure()) return moved;
    return this.payments.save(payment);
  }
}
