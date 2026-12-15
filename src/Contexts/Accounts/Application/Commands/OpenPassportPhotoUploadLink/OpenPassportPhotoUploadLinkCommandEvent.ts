import { CommandEvent } from '@Architecture/Domain';

/** The signed-in traveller opens an upload link for the photo of their passport. */
export class OpenPassportPhotoUploadLinkCommandEvent extends CommandEvent<Record<string, never>> {}
