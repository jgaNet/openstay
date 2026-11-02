import { CommandEvent } from '@Architecture/Domain';

/** A host, or a manager of its organisation, sets the last-minute discount of a listing: the days it reaches and the percentage it takes. */
export class SetLastMinuteDiscountCommandEvent extends CommandEvent<{
  id: string;
  withinDays: number;
  percent: number;
}> {}
