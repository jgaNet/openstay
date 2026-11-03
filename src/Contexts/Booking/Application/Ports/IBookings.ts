import { IResult } from '@Architecture/Domain';

import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';

/**
 * The bookings as the write side needs them: whole aggregates, loaded at the version they were stored at and saved over it
 * (ADR 8). The port also answers the facts a booking's rule needs about the collection: which booking a traveller made with a
 * key, so that the same key answers it (ADR 7), which requests have run out of time, for the sweep that expires them (ADR 8), and
 * which confirmed bookings are unpaid past their deadline, for the sweep that lapses them (ADR 34).
 * Its reads for the screens are the read side's (IBookingQueries).
 */
export interface IBookings {
  /** Stores a new booking, or saves a booking over the version it was read at; refused as a concurrency conflict otherwise. */
  save(booking: Booking): Promise<IResult<unknown>>;

  /** The booking with this id, or null when none has it. */
  load(id: string): Promise<Booking | null>;

  /** The booking this traveller made with this key, or null when they made none. */
  findByIdempotencyKey(travellerId: string, key: string): Promise<Booking | null>;

  /** The requests still waiting for their host whose time is up at `at`. */
  findRequestsDueBefore(at: string): Promise<Booking[]>;

  /** The confirmed bookings nobody paid whose payment deadline is up at `at`, for the sweep that lapses them (ADR 34). */
  findUnpaidDueBefore(at: string): Promise<Booking[]>;
}
