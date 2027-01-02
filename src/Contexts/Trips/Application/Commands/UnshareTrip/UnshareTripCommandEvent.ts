import { CommandEvent } from '@Architecture/Domain';

export interface UnshareTripPayload {
  tripId: string;
}

/** A member stops sharing their trip: its public link answers no more (the storm trip-review). */
export class UnshareTripCommandEvent extends CommandEvent<UnshareTripPayload> {}
