import { JourneyListing } from '@Contexts/Journeys/Domain/Journey/ReadModels';

/**
 * The listings a journey may choose, as Journeys asks Listings for them (ADR 195): Journeys owns the question, Listings' read model
 * answers it.
 */
export interface IJourneyListings {
  /** The listing of this id if Akoste offers it (published); null when there is none, or it is not published. */
  findListing(listingId: string): Promise<JourneyListing | null>;
}
