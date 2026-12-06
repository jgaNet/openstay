import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';

import { SendArrivalInstructionsCommandEvent } from './SendArrivalInstructionsCommandEvent';

/** At most this many bookings are read in one run; a longer backlog is taken by the next run. */
export const ARRIVAL_BATCH = 200;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The day before a paid stay's check-in, as the listing's time zone reads it, its arrival instructions fall due, once per booking:
 * each records `ArrivalInstructionsDue` with the listing's instructions as they stand, and Notifications sends them. It reads the
 * check-ins from yesterday to two days ahead, wide enough for every time zone; a stay whose check-in day has passed gets none.
 */
export class SendArrivalInstructionsCommandHandler extends CommandHandler<SendArrivalInstructionsCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly listings: IListingTerms,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(_event: SendArrivalInstructionsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    const candidates = await this.bookings.findArrivalInstructionsToDue(
      dayOf(at.getTime() - DAY_MS),
      dayOf(at.getTime() + 2 * DAY_MS),
      ARRIVAL_BATCH,
    );

    const due = [];
    for (const booking of candidates) {
      const arrival = await this.listings.arrivalOf(booking.listingId, booking.checkIn, booking.checkInFrom);
      if (!arrival) continue;
      if (at.getTime() < arrival.instructionsFrom.getTime()) continue;
      if (at.getTime() >= arrival.dayStarts.getTime() + DAY_MS) continue;
      if (booking.dueArrivalInstructions(at, arrival)) due.push(booking);
    }

    for (const booking of due) {
      const saved = await this.bookings.save(booking);
      if (saved.isFailure()) return saved;
    }
    for (const booking of due) this.publishDomainEvents(booking, context);
    return Result.ok({ due: due.length });
  }
}

function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}
