import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to take a weekly and a monthly discount, each a whole percentage from 0 to 50. */
export class SetDiscountsCommandEvent extends CommandEvent<{
  listingId: string;
  weeklyPercent: number;
  monthlyPercent: number;
}> {}
