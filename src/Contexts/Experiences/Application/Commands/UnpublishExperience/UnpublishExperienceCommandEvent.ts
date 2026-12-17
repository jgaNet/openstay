import { CommandEvent } from '@Architecture/Domain';

/** Asks for a published experience to be unpublished: back with its organiser side until it is published again. */
export class UnpublishExperienceCommandEvent extends CommandEvent<{ experienceId: string }> {}
