import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for a confirmed booking to move to other dates: the new check-in and check-out, from the caller, who must be the
 * traveller who made it. Whether the new stay can be given is the domain's to decide.
 */
export class ChangeBookingDatesCommandEvent extends CommandEvent<{
  bookingId: string;
  checkIn: string;
  checkOut: string;
}> {}
