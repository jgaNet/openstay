import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/**
 * A listing as another context reads its terms: who hosts it, where it is in its life, and the shortest and the
 * longest stay it takes. Whatever its state, a draft included, so that its host can keep a calendar before publishing.
 */
export interface TermsOfListing {
  id: string;
  hostId: string;
  status: ListingStatus;
  minNights: number;
  maxNights: number;
}

/**
 * The terms of a listing, as Booking reads them: a read port of Listings' own, in its Domain. The asking context
 * translates the answer through a port it owns (ListingTerms, ADR 4 and ADR 5).
 */
export interface ITermsOfListings {
  /** The terms of the listing with this id, or null when none has it. Who may see it is the asking context's rule. */
  findTerms(id: string): Promise<TermsOfListing | null>;
}
