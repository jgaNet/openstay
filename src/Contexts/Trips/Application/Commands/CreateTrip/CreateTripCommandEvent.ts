import { CommandEvent } from '@Architecture/Domain';

import { StageInput } from '@Contexts/Trips/Domain/Trip/DTOs';

export interface CreateTripPayload {
  name: string;
  from?: string;
  to?: string;
  stages?: StageInput[];
}

/** A signed-in account plans a trip: a name, its days or its stages (a trip planned by the assistant, kept in one go). */
export class CreateTripCommandEvent extends CommandEvent<CreateTripPayload> {}
