import { QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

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
  status: 'confirmed';
}
