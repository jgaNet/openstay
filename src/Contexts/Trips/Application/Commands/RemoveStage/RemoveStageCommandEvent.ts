import { CommandEvent } from '@Architecture/Domain';
export interface RemoveStagePayload {
  tripId: string;
  stageId: string;
}

/** A member removes a stage; the visits on its days stay. */
export class RemoveStageCommandEvent extends CommandEvent<RemoveStagePayload> {}
