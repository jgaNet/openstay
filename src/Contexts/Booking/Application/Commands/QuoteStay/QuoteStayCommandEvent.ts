import { CommandEvent } from '@Architecture/Domain';

/** A traveller asks what a stay at a listing would cost. */
export class QuoteStayCommandEvent extends CommandEvent<{
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
}> {}
