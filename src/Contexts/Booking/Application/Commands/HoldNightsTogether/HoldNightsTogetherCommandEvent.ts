import { CommandEvent } from '@Architecture/Domain';

/** Asks for the same nights to be held for the caller in several listings at once, as one stay (the group-holds storm). */
export class HoldNightsTogetherCommandEvent extends CommandEvent<{
  checkIn: string;
  checkOut: string;
  stays: { listingId: string; guests: number }[];
}> {}
