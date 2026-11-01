import { CommandEvent } from '@Architecture/Domain';

/** A signed-in traveller holds the nights of a stay of a listing, for a number of guests, for a while. */
export class HoldNightsCommandEvent extends CommandEvent<{
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
}> {}
