import { QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';

/** A booking as the traveller and the host read it: its stay, its lines, its total, its policy and its status. */
export interface BookingReadModel {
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
