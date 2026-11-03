import { CommandEvent } from '@Architecture/Domain';

export interface QuoteStayPayload {
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  /** The promotion code the traveller gives, as they gave it, or null (or absent) when none. */
  code?: string | null;
}

/** A signed-in traveller asks what a stay at a listing would cost. Answers the new quote's id as the operation's result. */
export class QuoteStayCommandEvent extends CommandEvent<QuoteStayPayload> {}
