/** The fee a listing asks for each guest above the ones its price includes, as a quote reads it. */
export interface ExtraGuestTerms {
  /** How many guests the price includes. */
  fromGuests: number;
  /** Cents per guest above `fromGuests` and per night. */
  perGuestPerNight: number;
}

/** The last-minute discount of a listing, as a quote reads it: a percentage for the stays that start within some days of today. */
export interface LastMinuteTerms {
  /** A stay whose check-in is at most this many days from today takes the discount. */
  withinDays: number;
  /** The percentage taken off the nights of such a stay. */
  percent: number;
}

/**
 * What a quote asks Pricing for the price of a stay beyond the nights: the fee per extra guest, and the last-minute discount. Pricing
 * decides them; Booking asks in its own words, through this port, answered by an adapter over Pricing's read ports, when the quote is
 * given and never cached. A quote freezes the answer.
 */
export interface IStayPrices {
  /** The fee of the listing, or null until its host sets one. */
  extraGuestsOf(listingId: string): Promise<ExtraGuestTerms | null>;

  /** The last-minute discount of the listing, or null until its host sets one. */
  lastMinuteOf(listingId: string): Promise<LastMinuteTerms | null>;
}
