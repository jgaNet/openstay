import { CommandEvent } from '@Architecture/Domain';

/** The host side removes a photo from a listing (feature listing-photos). */
export class RemoveListingPhotoCommandEvent extends CommandEvent<{ listingId: string; photoId: string }> {}
