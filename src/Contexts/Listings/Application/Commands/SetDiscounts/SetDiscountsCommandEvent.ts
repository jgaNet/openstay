import { CommandEvent } from '@Architecture/Domain';

/** A host sets the weekly and the monthly discount of one of its listings: a whole percentage from 0 to 50 each. */
export class SetDiscountsCommandEvent extends CommandEvent<{
  id: string;
  weeklyPercent: number;
  monthlyPercent: number;
}> {}
