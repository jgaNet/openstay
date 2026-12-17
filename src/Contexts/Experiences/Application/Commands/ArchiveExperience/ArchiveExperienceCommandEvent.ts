import { CommandEvent } from '@Architecture/Domain';

/** Asks for an experience to be archived, for good: nothing of it changes any more. */
export class ArchiveExperienceCommandEvent extends CommandEvent<{ experienceId: string }> {}
