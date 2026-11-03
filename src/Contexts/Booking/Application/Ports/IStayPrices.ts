/** The fee a listing asks for each guest above the ones its price includes, as a quote reads it. */
export interface ExtraGuestTerms {
  /** How many guests the price includes. */
  fromGuests: number;
  /** Cents per guest above `fromGuests` and per night. */
  perGuestPerNight: number;
}

/**
 * What a quote asks Pricing for the price of a stay beyond the nights: today the fee per extra guest. Pricing decides it; Booking asks
 * in its own words, through this port, answered by an adapter over Pricing's read port, when the quote is given and never cached.
 * A quote freezes the answer.
 */
export interface IStayPrices {
  /** The fee of the listing, or null until its host sets one. */
  extraGuestsOf(listingId: string): Promise<ExtraGuestTerms | null>;
}
