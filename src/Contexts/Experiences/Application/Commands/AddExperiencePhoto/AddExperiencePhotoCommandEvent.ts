import { CommandEvent } from '@Architecture/Domain';

/** The site, or an assistant with an image small enough to carry, adds a photo to an experience: its name and its bytes, as sent. */
export class AddExperiencePhotoCommandEvent extends CommandEvent<{
  experienceId: string;
  name: string;
  bytes: Uint8Array;
}> {}
