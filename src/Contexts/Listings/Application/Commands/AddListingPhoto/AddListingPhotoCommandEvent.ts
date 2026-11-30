import { CommandEvent } from '@Architecture/Domain';

/** The site, or an assistant with an image small enough to carry, adds a photo to a listing: its name and its bytes, as sent (feature listing-photos). */
export class AddListingPhotoCommandEvent extends CommandEvent<{ listingId: string; name: string; bytes: Uint8Array }> {}
