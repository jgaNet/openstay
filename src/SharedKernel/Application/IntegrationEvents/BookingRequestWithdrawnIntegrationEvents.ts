import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * Booking's word that a request ended at its traveller's hand (the withdraw-a-request storm), beside the facts of a request in
 * BookingIntegrationEvents: one subject, the request withdrawn, so that the contracts the other contexts hold from that file stay
 * as they were.
 */
/**
 * A traveller took back a request still waiting for its host (the withdraw-a-request storm): its nights are free again and nothing was
 * owed for it, so nothing is refunded. It is not a cancellation. `hostId` is the account a notice of it is for; `checkIn` and
 * `checkOut` are the stay's first night and day of departure (YYYY-MM-DD); `withdrawnAt` is when it was withdrawn, an ISO instant.
 */
export interface BookingRequestWithdrawnPayload {
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  withdrawnAt: string;
}

export class BookingRequestWithdrawnIntegrationEvent extends IntegrationEvent<BookingRequestWithdrawnPayload> {}
