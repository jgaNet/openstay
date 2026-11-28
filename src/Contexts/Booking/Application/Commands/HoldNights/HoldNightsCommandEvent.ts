import { CommandEvent } from '@Architecture/Domain';

/** Asks for the nights of a stay at a listing to be held for the caller while they decide. */
export class HoldNightsCommandEvent extends CommandEvent<{
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
}> {}
