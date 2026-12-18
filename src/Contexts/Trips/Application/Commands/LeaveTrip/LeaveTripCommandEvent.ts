import { CommandEvent } from '@Architecture/Domain';
export interface LeaveTripPayload {
  tripId: string;
}

/** A member leaves a trip; their calendar link answers no more. */
export class LeaveTripCommandEvent extends CommandEvent<LeaveTripPayload> {}
