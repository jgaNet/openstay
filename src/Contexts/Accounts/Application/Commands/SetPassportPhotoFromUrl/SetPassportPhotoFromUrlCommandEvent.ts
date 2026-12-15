import { CommandEvent } from '@Architecture/Domain';

/**
 * The signed-in traveller sets the photo of their passport from the public https address of an image: one they gave, or the
 * temporary address of a file they sent their assistant.
 */
export class SetPassportPhotoFromUrlCommandEvent extends CommandEvent<{ url: string }> {}
