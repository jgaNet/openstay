import { CommandEvent } from '@Architecture/Domain';

export interface PassSuggestionPayload {
  tripId: string;
  suggestionId: string;
}

/** A member passes a visit proposed: it is no longer proposed. */
export class PassSuggestionCommandEvent extends CommandEvent<PassSuggestionPayload> {}
