import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to take the days a stay may start on and end on: each a non-empty list of weekdays, monday to sunday. */
export class SetArrivalDaysCommandEvent extends CommandEvent<{
  listingId: string;
  checkInDays: string[];
  checkOutDays: string[];
}> {}
