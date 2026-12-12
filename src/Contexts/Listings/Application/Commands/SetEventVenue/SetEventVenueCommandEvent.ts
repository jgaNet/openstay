import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the host's listing to be let as an event venue (`venue: true`, with the people it receives, those it sleeps, the events it
 * takes and the deposit asked, in the listing's currency's minor unit) or as a home again (`venue: false`). Every value is the domain's
 * to refuse (the event-venues storm).
 */
export class SetEventVenueCommandEvent extends CommandEvent<{
  listingId: string;
  venue: boolean;
  attendees?: unknown;
  sleeps?: unknown;
  eventTypes?: unknown;
  deposit?: unknown;
}> {}
