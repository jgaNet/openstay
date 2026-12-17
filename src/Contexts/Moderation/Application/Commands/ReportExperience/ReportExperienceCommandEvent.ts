import { CommandEvent } from '@Architecture/Domain';

/** Asks to report an experience shown to anyone, for a reason of the list, with details if any; the report's id is the result. */
export class ReportExperienceCommandEvent extends CommandEvent<{
  experienceId: string;
  reason: string;
  details?: string;
}> {}
