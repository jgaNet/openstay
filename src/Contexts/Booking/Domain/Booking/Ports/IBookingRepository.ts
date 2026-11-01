import { IResult } from '@Architecture/Domain';

import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';

export interface IBookingRepository {
  /** The booking this traveller made with this key, or null: the same request sent again answers it. */
  findByIdempotencyKey(travellerId: string, key: string): Promise<Booking | null>;
  /** The booking, or null. */
  findById(id: string): Promise<Booking | null>;
  /** The requests still written as waiting whose time had passed at `now`: the ones the sweep expires. */
  requestsExpiredAt(now: Date): Promise<Booking[]>;
  /**
   * Stores a new booking, or a booking at the version it was read at as version + 1; refuses, with a
   * ConcurrencyConflictException, one that is no longer at the stored version.
   */
  save(booking: Booking): Promise<IResult<void>>;
}
