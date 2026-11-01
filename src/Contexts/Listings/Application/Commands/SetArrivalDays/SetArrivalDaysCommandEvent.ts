import { CommandEvent } from '@Architecture/Domain';

/** A host sets on which weekdays a stay at one of its listings may start and end: each a list of monday … sunday. */
export class SetArrivalDaysCommandEvent extends CommandEvent<{
  id: string;
  checkInDays: string[];
  checkOutDays: string[];
}> {}
