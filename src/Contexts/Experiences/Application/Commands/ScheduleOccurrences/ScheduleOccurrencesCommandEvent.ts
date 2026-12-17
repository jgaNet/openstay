import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for occurrences of an experience to be scheduled: one from `start` to `end` (`YYYY-MM-DDTHH:MM` on a clock of its place), with a
 * capacity or none, repeated every week until `repeatWeeklyUntil` when it is given.
 */
export class ScheduleOccurrencesCommandEvent extends CommandEvent<{
  experienceId: string;
  start: string;
  end: string;
  capacity?: number | null;
  repeatWeeklyUntil?: string | null;
}> {}
