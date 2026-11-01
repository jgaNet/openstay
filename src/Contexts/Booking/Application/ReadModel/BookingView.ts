import { BookingLine } from '@Contexts/Booking/Domain/Booking/Booking';
import { BookingStatus } from '@Contexts/Booking/Domain/Booking/BookingStatus';

/**
 * A booking as a screen reads it: what the quote showed, and its status as of the moment it is read. A request that
 * waits for its host carries the moment it expires; a request whose time has passed reads as expired.
 */
export interface BookingView {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: BookingLine[];
  total: number;
  cancellationPolicy: string;
  status: BookingStatus;
  expiresAt?: string;
}
