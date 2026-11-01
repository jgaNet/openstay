import { CommandEvent } from '@Architecture/Domain';

/** A traveller asks what a stay at a listing would cost: a check-in, a check-out and a number of guests. */
export class QuoteStayCommandEvent extends CommandEvent<{
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
}> {}
