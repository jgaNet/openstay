import { IResult } from '@Architecture/Domain';

import { ListingPhotoType } from '@Contexts/Listings/Domain/Listing/ListingPhotoFile';

/** A photo once normalised: the bytes to keep, their type, and the size of the image they hold, upright. */
export interface NormalisedPhoto {
  bytes: Uint8Array;
  type: ListingPhotoType;
  width: number;
  height: number;
}

/**
 * What a photo becomes before it is kept (feature import-listing-photos), the port an image library answers. Given bytes whose type
 * the listing already read from them, it reads the image's size from its header and refuses one past the limits the listing sets
 * (`InvalidPhotoDimensions`, `ListingPhotoFile.dimensionsAllowed`) before decoding a pixel, refuses bytes that do not decode
 * (`InvalidPhotoContent`), turns the image upright when it carries an orientation, and strips its metadata (EXIF, GPS, XMP), in its
 * own type. Bytes with no orientation and no metadata are answered as they were given: they are not compressed again.
 */
export interface IPhotoNormaliser {
  normalise(file: { type: ListingPhotoType; bytes: Uint8Array }): Promise<IResult<NormalisedPhoto>>;
}
