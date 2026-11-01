import { IResult } from '@Architecture/Domain';

import { Delivery } from '@Contexts/Notifications/Domain/Delivery/Delivery';

export interface IDeliveryRepository {
  findById(id: string): Promise<Delivery | null>;
  /** The delivery owed for a booking, or null: a booking is owed one notice, never a second under another id. */
  findByBooking(bookingId: string): Promise<Delivery | null>;
  /** The deliveries not yet accepted whose next attempt is due at `at`, the oldest first. */
  dueAt(at: Date): Promise<Delivery[]>;
  /** Stores version + 1; refuses, with a ConcurrencyConflictException, a delivery no longer at the stored version. */
  save(delivery: Delivery): Promise<IResult<void>>;
}
