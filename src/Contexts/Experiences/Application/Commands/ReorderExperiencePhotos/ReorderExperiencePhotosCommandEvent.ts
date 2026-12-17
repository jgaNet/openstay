import { CommandEvent } from '@Architecture/Domain';

/** Its organiser puts the photos of an experience in a new order, the first the cover. */
export class ReorderExperiencePhotosCommandEvent extends CommandEvent<{ experienceId: string; photoIds: string[] }> {}
