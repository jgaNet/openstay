import { IResult } from '@Architecture/Domain';

import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';

export interface IBookingRepository {
  /** The booking this traveller made with this key, or null: the same request sent again answers it. */
  findByIdempotencyKey(travellerId: string, key: string): Promise<Booking | null>;
  /** A booking is written once: refuses, with a ConcurrencyConflictException, one already stored. */
  save(booking: Booking): Promise<IResult<void>>;
}
