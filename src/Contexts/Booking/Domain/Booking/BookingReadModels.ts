import { QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

/**
 * Where a booking is. `requested` is a request waiting for its host; `confirmed` is a stay that is kept; `declined` is a
 * request its host declined; `expired` is a request nobody decided in time. A request past its time reads as `expired`.
 */
export type BookingStatus = 'requested' | 'confirmed' | 'declined' | 'expired';

/** A booking as a screen reads it: the stay, and the lines and policy it was booked with, kept as the quote showed them. */
export interface BookingView {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: string;
  status: BookingStatus;
  /** Only a request waiting for its host has one: the moment it expires if nobody decides. */
  expiresAt?: string;
}
