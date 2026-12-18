import { CommandEvent } from '@Architecture/Domain';

import { PlaceInput } from '@Contexts/Trips/Domain/Trip/DTOs';

export interface ChangeStagePayload {
  tripId: string;
  stageId: string;
  place?: PlaceInput;
  checkIn?: string;
  checkOut?: string;
}

/** A member changes a stage's place or dates. */
export class ChangeStageCommandEvent extends CommandEvent<ChangeStagePayload> {}
