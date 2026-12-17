import { IResult } from '@Architecture/Domain';

import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';

/** The bookings as aggregates. It answers the facts the rules need about the collection, and never a new identity. */
export interface IBookingRepository {
  findById(id: string): Promise<Booking | null>;
  /** The booking this traveller made with this key, or null when they never used it. */
  findByTravellerAndKey(travellerId: string, key: string): Promise<Booking | null>;
  /** The requests still waiting whose time has passed by `at`, the oldest first: at most `limit` of them. */
  findRequestsPastTime(at: Date, limit: number): Promise<Booking[]>;
  /** The confirmed bookings not paid whose payment is past its deadline by `at`, the earliest deadline first: at most `limit`. */
  findUnpaidPastDue(at: Date, limit: number): Promise<Booking[]>;
  /**
   * The confirmed bookings not paid, not held and not reminded yet whose deadline is after `after` and no later than `until`, the
   * earliest deadline first: at most `limit` (the payment-deadline storm). The sweep reminds their travellers.
   */
  findPaymentsToRemind(after: Date, until: Date, limit: number): Promise<Booking[]>;
  /**
   * The confirmed bookings paid whose arrival instructions have not fallen due, with a check-in from the day `from` to the day `to`
   * (YYYY-MM-DD), the earliest check-in first: at most `limit`. The sweep decides with each listing's time zone which are due.
   */
  findArrivalInstructionsToDue(from: string, to: string, limit: number): Promise<Booking[]>;
  /**
   * The confirmed bookings paid by card whose arrival is not settled, with a check-in from the day `from` to the day `to`, the earliest
   * check-in first: at most `limit`. The sweep decides with each listing's time zone which are presumed.
   */
  findArrivalsToPresume(from: string, to: string, limit: number): Promise<Booking[]>;
  /**
   * The confirmed bookings of this host whose check-in is after the day `after` (YYYY-MM-DD), the earliest check-in first:
   * the stays to come a suspension cancels (request 66).
   */
  findConfirmedStaysToComeOf(hostId: string, after: string): Promise<Booking[]>;
  /**
   * Saves a new booking, made at version 0, or a booking read at its version: stored at version + 1 only if the stored
   * one is still at that version, and otherwise a conflict the handler re-decides.
   */
  save(booking: Booking): Promise<IResult<undefined>>;
}
