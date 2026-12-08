import { CommandEvent } from '@Architecture/Domain';

/** The host closes the upload link of one of their listings before it expires (ADR 130). */
export class ClosePhotoUploadLinkCommandEvent extends CommandEvent<{ listingId: string }> {}
