import { IResult } from '@Architecture/Domain';

import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';

/**
 * The bookings as the write side needs them: a booking is written once and never changed. The port answers the one fact
 * a booking's rule needs about the collection: which booking a traveller made with a key, so that the same key answers it
 * (ADR 7). Its reads are the read side's (IBookingQueries).
 */
export interface IBookings {
  save(booking: Booking): Promise<IResult<unknown>>;

  /** The booking this traveller made with this key, or null when they made none. */
  findByIdempotencyKey(travellerId: string, key: string): Promise<Booking | null>;
}
