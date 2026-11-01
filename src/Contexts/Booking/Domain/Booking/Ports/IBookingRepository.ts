import { IResult } from '@Architecture/Domain';

import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';

/** The bookings as aggregates. It answers the one fact the idempotency rule needs about the collection. */
export interface IBookingRepository {
  /** The booking this traveller made with this key, or null when they never used it. */
  findByTravellerAndKey(travellerId: string, key: string): Promise<Booking | null>;
  /** A booking is saved once, when it is made. A key already used by the traveller is a conflict. */
  save(booking: Booking): Promise<IResult<undefined>>;
}
