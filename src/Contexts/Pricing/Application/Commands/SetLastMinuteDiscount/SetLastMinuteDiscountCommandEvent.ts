import { CommandEvent } from '@Architecture/Domain';

export interface SetLastMinuteDiscountPayload {
  listingId: string;
  withinDays: number;
  percent: number;
}

/** A signed-in host sets the last-minute discount: a percentage off the nights of the stays that start within some days of today. */
export class SetLastMinuteDiscountCommandEvent extends CommandEvent<SetLastMinuteDiscountPayload> {}
