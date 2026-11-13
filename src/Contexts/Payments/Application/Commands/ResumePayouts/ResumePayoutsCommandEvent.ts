import { CommandEvent } from '@Architecture/Domain';

/** Asks for the payouts to go on (feature 100). Only an administrator resumes them, and resuming when not paused is refused. */
export class ResumePayoutsCommandEvent extends CommandEvent<Record<string, never>> {}
