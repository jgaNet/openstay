import { CommandEvent } from '@Architecture/Domain';

export interface ChangeBookingDatesPayload {
  bookingId: string;
  checkIn: string;
  checkOut: string;
}

/**
 * The traveller of a confirmed booking moves it to new dates: the new stay is priced as a quote for those dates would be, at the
 * listing's terms of today, and the calendar gives every new night, in the same transaction (ADR 23).
 */
export class ChangeBookingDatesCommandEvent extends CommandEvent<ChangeBookingDatesPayload> {}
