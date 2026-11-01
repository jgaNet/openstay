import { BookingLine } from '@Contexts/Booking/Domain/Booking/Booking';

/** A booking as a screen reads it: what the quote showed, and its status. */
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
  status: 'confirmed';
}
