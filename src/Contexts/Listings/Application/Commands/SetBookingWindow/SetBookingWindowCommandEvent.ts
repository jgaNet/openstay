import { CommandEvent } from '@Architecture/Domain';

/** A host sets how soon, and how far ahead, a stay at one of its listings may start: the notice and the advance, in days. */
export class SetBookingWindowCommandEvent extends CommandEvent<{
  id: string;
  minNoticeDays: number;
  maxAdvanceDays: number;
}> {}
