import { CommandEvent } from '@Architecture/Domain';

import { VisitInput } from '@Contexts/Trips/Domain/Trip/DTOs';

export interface AddVisitsPayload {
  tripId: string;
  visits: VisitInput[];
}

/** A member, or the assistant on a member's word, adds visits to a trip in one go. */
export class AddVisitsCommandEvent extends CommandEvent<AddVisitsPayload> {}
