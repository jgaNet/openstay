import { IResult } from '@Architecture/Domain';

import { Delivery } from '@Contexts/Notifications/Domain/Delivery/Delivery';

/**
 * The deliveries as the write side needs them: whole aggregates, saved over the version they were read at (ADR 11). The port
 * also answers the one fact the sender needs about the collection: which notices are due at a time.
 */
export interface IDeliveries {
  /** Stores a new delivery, or saves one over the version it was read at; refused as a concurrency conflict otherwise. */
  save(delivery: Delivery): Promise<IResult<unknown>>;

  /** Whether a notice is already owed for this booking: a booking owes its host one notice, whatever asks again. */
  hasNoticeFor(bookingId: string): Promise<boolean>;

  /** The notices not yet accepted whose next attempt is due at `at`, the earliest first. */
  findDueBefore(at: string): Promise<Delivery[]>;
}
