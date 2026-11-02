import { CommandEvent } from '@Architecture/Domain';

/** A traveller asks what a stay at a listing would cost: a check-in, a check-out and a number of guests. */
export class QuoteStayCommandEvent extends CommandEvent<{
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  /** A promotion code the traveller gives, if any: its discount is taken when it is the largest and the code has a use left. */
  code?: string;
}> {}
