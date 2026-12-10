import { CommandEvent } from '@Architecture/Domain';

/** The signed-in traveller removes the photo of their passport (ADR 144). */
export class RemovePassportPhotoCommandEvent extends CommandEvent<Record<string, never>> {}
