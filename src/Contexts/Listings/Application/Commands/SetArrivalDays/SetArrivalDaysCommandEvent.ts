import { CommandEvent } from '@Architecture/Domain';

export interface SetArrivalDaysPayload {
  listingId: string;
  checkInDays: string[];
  checkOutDays: string[];
}

/** A signed-in host sets the days of the week a stay of one of their listings may start on and end on. */
export class SetArrivalDaysCommandEvent extends CommandEvent<SetArrivalDaysPayload> {}
