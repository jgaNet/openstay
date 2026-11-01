import { CommandEvent } from '@Architecture/Domain';

export interface HoldNightsPayload {
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
}

/** A signed-in traveller holds the nights of a stay while deciding. Answers the new hold's id as the operation's result. */
export class HoldNightsCommandEvent extends CommandEvent<HoldNightsPayload> {}
