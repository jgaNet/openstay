import { CommandEvent } from '@Architecture/Domain';

/** Asks for an experience moderation suspended to be shown again, with the note of the administrator who reinstates it. */
export class ReinstateExperienceCommandEvent extends CommandEvent<{ experienceId: string; note: string }> {}
