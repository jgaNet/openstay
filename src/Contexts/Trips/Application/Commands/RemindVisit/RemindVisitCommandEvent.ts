import { CommandEvent } from '@Architecture/Domain';

export interface RemindVisitPayload {
  tripId: string;
  visitId: string;
  /** Minutes before the visit's time: 15, 30 or 60; null for none. */
  minutes: number | null;
}

/** A member asks to be reminded of a visit some minutes before its time, in their own calendar of the trip, or no more. */
export class RemindVisitCommandEvent extends CommandEvent<RemindVisitPayload> {}
