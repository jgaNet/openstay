import { CommandEvent } from '@Architecture/Domain';

/** An assistant adds a photo to an experience from the public https address of an image. */
export class AddExperiencePhotoFromUrlCommandEvent extends CommandEvent<{ experienceId: string; url: string }> {}
