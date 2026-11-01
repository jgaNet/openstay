import { CommandEvent } from '@Architecture/Domain';

/** The host sets the shortest and the longest stay the listing takes, in nights. */
export class SetStayLimitsCommandEvent extends CommandEvent<{
  listingId: string;
  minNights: number;
  maxNights: number;
}> {}
