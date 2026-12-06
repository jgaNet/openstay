import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';

import { PresumeArrivalsCommandEvent } from './PresumeArrivalsCommandEvent';

/** At most this many bookings are read in one run; a longer backlog is taken by the next run. */
export const PRESUME_BATCH = 200;

/** Only the arrivals of the last days are presumed, so that a stay that arrived before the feature is not presumed again. */
export const PRESUME_WITHIN_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Presumes the arrivals of stays paid by card that nobody confirmed 24 hours after their arrival time, read in the listing's time
 * zone: each records `ArrivalPresumed`, once, and Payments releases the payout unless a claim holds it (ADR 118). It reads the
 * check-ins of the last 7 days only.
 */
export class PresumeArrivalsCommandHandler extends CommandHandler<PresumeArrivalsCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly listings: IListingTerms,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(_event: PresumeArrivalsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    const candidates = await this.bookings.findArrivalsToPresume(
      dayOf(at.getTime() - PRESUME_WITHIN_DAYS * DAY_MS),
      dayOf(at.getTime()),
      PRESUME_BATCH,
    );

    const presumed = [];
    for (const booking of candidates) {
      const arrival = await this.listings.arrivalOf(booking.listingId, booking.checkIn, booking.checkInFrom);
      if (!arrival) continue;
      if (booking.presumeArrival(at, arrival.arrivesAt)) presumed.push(booking);
    }

    for (const booking of presumed) {
      const saved = await this.bookings.save(booking);
      if (saved.isFailure()) return saved;
    }
    for (const booking of presumed) this.publishDomainEvents(booking, context);
    return Result.ok({ presumed: presumed.length });
  }
}

function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}
