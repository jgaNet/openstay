import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';

import { RemindPaymentsCommandEvent } from './RemindPaymentsCommandEvent';

/** At most this many bookings are reminded in one run; a longer backlog is taken by the next run. */
export const REMINDER_BATCH = 200;

/**
 * Reminds the traveller of each confirmed booking not paid yet whose deadline falls within `leadSeconds`, once per booking: each
 * records `PaymentReminderDue`, and Notifications tells the traveller how long they have left before the booking lapses (the
 * payment-deadline storm). A deadline already passed is the lapse's, not a reminder's.
 */
export class RemindPaymentsCommandHandler extends CommandHandler<RemindPaymentsCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly leadSeconds: number,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(_event: RemindPaymentsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    const candidates = await this.bookings.findPaymentsToRemind(
      at,
      new Date(at.getTime() + this.leadSeconds * 1000),
      REMINDER_BATCH,
    );
    const reminded = candidates.filter(booking => booking.remindPayment(at, this.leadSeconds));

    for (const booking of reminded) {
      const saved = await this.bookings.save(booking);
      if (saved.isFailure()) return saved;
    }
    for (const booking of reminded) this.publishDomainEvents(booking, context);
    return Result.ok({ reminded: reminded.length });
  }
}
