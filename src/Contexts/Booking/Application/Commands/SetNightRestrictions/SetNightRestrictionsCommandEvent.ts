import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the restrictions of the nights from `from` up to the night before `to` (the hotel-distribution storm): the least number of
 * nights of a stay arriving on each (null for none), and whether each is closed to arrival and to departure. Left out, a restriction keeps
 * what each night had.
 */
export class SetNightRestrictionsCommandEvent extends CommandEvent<{
  listingId: string;
  from: string;
  to: string;
  minNightsFromArrival?: number | null;
  closedToArrival?: boolean;
  closedToDeparture?: boolean;
}> {}
