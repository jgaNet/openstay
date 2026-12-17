import { CommandEvent } from '@Architecture/Domain';

/** Its organiser removes a photo from an experience. */
export class RemoveExperiencePhotoCommandEvent extends CommandEvent<{ experienceId: string; photoId: string }> {}
