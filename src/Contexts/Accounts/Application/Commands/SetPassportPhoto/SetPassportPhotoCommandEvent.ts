import { CommandEvent } from '@Architecture/Domain';

/** The signed-in traveller sets the photo of their passport from its bytes, as sent (ADR 145). */
export class SetPassportPhotoCommandEvent extends CommandEvent<{ bytes: Uint8Array }> {}
