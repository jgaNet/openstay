import { CommandEvent } from '@Architecture/Domain';
export interface DetachBookingPayload {
  tripId: string;
  stageId: string;
}

/** A member detaches a stage's booking. */
export class DetachBookingCommandEvent extends CommandEvent<DetachBookingPayload> {}
