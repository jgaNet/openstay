import { CommandEvent } from '@Architecture/Domain';

/** The host's assistant, or the site, opens an upload link for one of the host's listings (ADR 130). */
export class OpenPhotoUploadLinkCommandEvent extends CommandEvent<{ listingId: string }> {}
