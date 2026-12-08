import { CommandEvent } from '@Architecture/Domain';

/** The host closes the upload link of one of their listings before it expires (ADR 129). */
export class ClosePhotoUploadLinkCommandEvent extends CommandEvent<{ listingId: string }> {}
