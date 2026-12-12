import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for a quote of a stay at a listing: the check-in and the check-out (YYYY-MM-DD) and the number of guests, and a promotion code
 * of the listing if the traveller gives one (ADR 47). A code the listing does not have, or has no use left, refuses the quote.
 */
export class QuoteStayCommandEvent extends CommandEvent<{
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  /** How many of the guests are children, younger than the age the city exempts; 0 when none (feature 91). */
  children?: number;
  /** How many of the guests sleep, at an event venue; 0 when none (the event-venues storm). */
  sleepers?: number;
  code?: string;
}> {}
