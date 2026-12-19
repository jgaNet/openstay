import { CommandEvent } from '@Architecture/Domain';

export interface KeepSuggestionPayload {
  tripId: string;
  suggestionId: string;
  day: string | null;
}

/** A member keeps a visit proposed: it becomes a visit of the trip, on the day chosen or else its own. */
export class KeepSuggestionCommandEvent extends CommandEvent<KeepSuggestionPayload> {}
