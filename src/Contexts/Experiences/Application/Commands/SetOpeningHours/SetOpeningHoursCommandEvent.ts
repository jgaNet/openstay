import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for when a permanent experience is open to be said again: for each day of the week, its ranges of hours in the time zone of its
 * place, and the dates it is closed. A week with no range and no closed date clears them.
 */
export class SetOpeningHoursCommandEvent extends CommandEvent<{
  experienceId: string;
  week: Record<string, { from: string; to: string }[]>;
  closedDates: string[];
}> {}
