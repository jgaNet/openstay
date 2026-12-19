import { CommandEvent } from '@Architecture/Domain';

import { SuggestionInput } from '@Contexts/Trips/Domain/Trip/DTOs';

export interface SuggestVisitsPayload {
  tripId: string;
  suggestions: SuggestionInput[];
}

/** A member, or the assistant for a member, proposes visits to the trip's members, each with its reason. */
export class SuggestVisitsCommandEvent extends CommandEvent<SuggestVisitsPayload> {}
