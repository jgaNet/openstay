import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to take a window: the fewest days of notice (0 to 30) and the most days ahead (1 to 730). */
export class SetBookingWindowCommandEvent extends CommandEvent<{
  listingId: string;
  minNoticeDays: number;
  maxAdvanceDays: number;
}> {}
