import { CommandEvent } from '@Architecture/Domain';
export interface ChangeTripPayload {
  tripId: string;
  name?: string;
  from?: string;
  to?: string;
}

/** A member changes a trip's name or days. */
export class ChangeTripCommandEvent extends CommandEvent<ChangeTripPayload> {}
