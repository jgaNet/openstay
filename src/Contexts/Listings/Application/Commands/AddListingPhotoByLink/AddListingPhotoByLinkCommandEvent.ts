import { CommandEvent } from '@Architecture/Domain';

/** Whoever holds a listing's upload link adds a photo from their device, without signing in: its name and its bytes (ADR 129). */
export class AddListingPhotoByLinkCommandEvent extends CommandEvent<{
  secret: string;
  name: string;
  bytes: Uint8Array;
}> {}
