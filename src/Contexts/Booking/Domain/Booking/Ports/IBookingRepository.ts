import { Id, IResult } from '@Architecture/Domain';

import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';

/**
 * Loads and saves bookings. A booking is added once, and then changed by its host's decision or by its expiry; each
 * save is at the version the booking was read at. The questions about the collection a rule needs are answered here:
 * which booking a traveller made with an Idempotency-Key, and which requests have passed their time without a decision.
 */
export interface IBookingRepository {
  /** The booking with this id, or undefined when there is none. */
  findById(id: Id): Promise<Booking | undefined>;
  /** The booking this traveller made with this key, or undefined when there is none. */
  findByIdempotencyKey(travellerId: string, key: string): Promise<Booking | undefined>;
  /** The requests still recorded as waiting whose time has passed by `at`, oldest expiry first. */
  findRequestsDueBy(at: Date): Promise<Booking[]>;
  /** The confirmed bookings not paid whose payment deadline has passed by `at`, oldest deadline first. */
  findUnpaidDueBy(at: Date): Promise<Booking[]>;
  /**
   * Stores the booking: added at its first save, then changed at the version + 1. A stale version is a
   * ConcurrencyConflict; a booking that cannot be stored is a failed result, never thrown.
   */
  save(booking: Booking): Promise<IResult<unknown>>;
}
