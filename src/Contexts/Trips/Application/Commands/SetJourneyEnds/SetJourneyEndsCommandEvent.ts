import { CommandEvent } from '@Architecture/Domain';

import { JourneyEndsInput } from '@Contexts/Trips/Domain/Trip/DTOs';

export interface SetJourneyEndsPayload extends JourneyEndsInput {
  tripId: string;
}

/** A member says how they come to the trip and leave it: where from and where to, how, and at what time, each their own. */
export class SetJourneyEndsCommandEvent extends CommandEvent<SetJourneyEndsPayload> {}
