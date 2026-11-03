import { CommandEvent } from '@Architecture/Domain';

/** A host chooses how they are paid: per booking (`daily`) or once a week on a weekday (`weekly`). The values are the domain's to judge. */
export class SetPayoutScheduleCommandEvent extends CommandEvent<{
  schedule: string;
  weekday?: string | null;
}> {}
