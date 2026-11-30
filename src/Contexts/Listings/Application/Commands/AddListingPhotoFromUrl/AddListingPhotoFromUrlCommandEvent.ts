import { CommandEvent } from '@Architecture/Domain';

/** An assistant adds a photo to a listing from the public https address of an image it was given (feature listing-photos). */
export class AddListingPhotoFromUrlCommandEvent extends CommandEvent<{ listingId: string; url: string }> {}
