/** A change of state of a booking, as Listings reads it for the listing's history: the state, who made it (null for nobody), when. */
export interface ListingBookingChange {
  status: string;
  by: string | null;
  at: string;
}

/** A booking of the listing, with every change of its state, oldest first, as Listings reads it (ADR 167). */
export interface ListingBookingStory {
  bookingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  madeAt: string;
  changes: ListingBookingChange[];
}

/** The bookings of a listing and what became of each, answered from Booking's read model (ADR 167). */
export interface IListingBookingHistories {
  ofListing(listingId: string): Promise<ListingBookingStory[]>;
}
