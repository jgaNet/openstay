import { Id, IResult } from '@Architecture/Domain';

import { Delivery } from '@Contexts/Notifications/Domain/Delivery/Delivery';

/** The deliveries: a notice owed, and whether the service has accepted it. */
export interface IDeliveryRepository {
  findById(id: Id): Promise<Delivery | undefined>;
  /** The delivery of the notice about this booking, if one is owed or done: a booking has at most one. */
  findByBooking(bookingId: string): Promise<Delivery | undefined>;
  /** The deliveries the service has not accepted yet, oldest first. */
  findOwed(): Promise<Delivery[]>;
  /** Added at its first save, then changed at the version + 1; a stale version is a ConcurrencyConflict. */
  save(delivery: Delivery): Promise<IResult<unknown>>;
}
