import { BookingLine } from '@Contexts/Booking/Domain/Booking/Booking';
import { HouseRules } from '@Contexts/Booking/Domain/HouseRules';

/**
 * One version of the conditions a booking was under, as a screen reads it: the moment it began (`since`), the account that
 * brought it in (`by`), and the stay, guests, lines, total, cancellation policy and house rules it had. Numbered from 1.
 */
export interface BookingConditionsVersionView {
  version: number;
  since: string;
  by: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: BookingLine[];
  total: number;
  cancellationPolicy: string;
  houseRules: HouseRules;
}

/** A booking's conditions with its parties: the traveller who booked it, the host of its listing, and every version, oldest first. */
export interface BookingConditionsView {
  listingId: string;
  travellerId: string;
  hostId: string;
  versions: BookingConditionsVersionView[];
}
