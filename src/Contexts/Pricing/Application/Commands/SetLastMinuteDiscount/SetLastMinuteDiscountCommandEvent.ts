import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to take `percent` off the stays that start within `withinDays` days from today. */
export class SetLastMinuteDiscountCommandEvent extends CommandEvent<{
  listingId: string;
  withinDays: number;
  percent: number;
}> {}
