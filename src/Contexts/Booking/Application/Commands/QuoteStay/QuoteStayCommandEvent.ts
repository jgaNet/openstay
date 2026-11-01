import { CommandEvent } from '@Architecture/Domain';

/** Asks for a quote of a stay at a listing: the check-in and the check-out (YYYY-MM-DD) and the number of guests. */
export class QuoteStayCommandEvent extends CommandEvent<{
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
}> {}
