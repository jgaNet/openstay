import { CommandEvent } from '@Architecture/Domain';

import { PlaceInput } from '@Contexts/Trips/Domain/Trip/DTOs';

export interface AddStagePayload {
  tripId: string;
  place: PlaceInput;
  checkIn: string;
  checkOut: string;
}

/** A member adds a stage to a trip. */
export class AddStageCommandEvent extends CommandEvent<AddStagePayload> {}
