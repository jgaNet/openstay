import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to take stays of at least `minNights` and at most `maxNights` nights. */
export class SetStayLimitsCommandEvent extends CommandEvent<{
  listingId: string;
  minNights: number;
  maxNights: number;
}> {}
