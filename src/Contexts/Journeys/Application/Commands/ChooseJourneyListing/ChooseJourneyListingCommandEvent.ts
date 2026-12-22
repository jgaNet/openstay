import { CommandEvent } from '@Architecture/Domain';

export interface ChooseJourneyListingPayload {
  journeyId: string;
  /** The listing chosen, by Listings' id. */
  listingId: string;
}

/** The owner of a journey chooses the listing they want to book. */
export class ChooseJourneyListingCommandEvent extends CommandEvent<ChooseJourneyListingPayload> {}
