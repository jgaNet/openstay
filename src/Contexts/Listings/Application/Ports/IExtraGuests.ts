/** The fee a listing asks for each guest above the ones its price includes, as a listing shows it. */
export interface ExtraGuestsView {
  fromGuests: number;
  perGuestPerNight: number;
}

/**
 * What Listings asks about a listing's price to show it: the fee per extra guest, which Pricing decides. Listings asks in its own
 * words, through this port, answered by an adapter over Pricing's read port; read when the query runs, and never cached.
 */
export interface IExtraGuests {
  /** The fee of the listing, or null until its host sets one. */
  of(listingId: string): Promise<ExtraGuestsView | null>;
}
