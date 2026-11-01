import { IResult } from '@Architecture/Domain';

import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';

/**
 * Loads and saves bookings. A booking is added once and never changed. The one question about the collection a rule
 * needs is answered here: which booking a traveller made with an Idempotency-Key, so that a repeated request makes none.
 */
export interface IBookingRepository {
  /** The booking this traveller made with this key, or undefined when there is none. */
  findByIdempotencyKey(travellerId: string, key: string): Promise<Booking | undefined>;
  /** Stores the booking. A booking that is already stored is a failed result, never thrown. */
  save(booking: Booking): Promise<IResult<unknown>>;
}
