import { CommandEvent } from '@Architecture/Domain';

export interface SetDiscountsPayload {
  listingId: string;
  weeklyPercent: number;
  monthlyPercent: number;
}

/** A signed-in host sets the weekly and the monthly discount of one of their listings, in whole percentages. */
export class SetDiscountsCommandEvent extends CommandEvent<SetDiscountsPayload> {}
