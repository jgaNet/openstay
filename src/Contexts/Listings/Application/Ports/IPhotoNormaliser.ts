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
 * (`InvalidPhotoContent`), turns the image upright when it carries an orientation, and writes it again in its own type with no
 * metadata (EXIF, GPS, XMP): always, whatever the header says (ADR 157), so the bytes given are never kept as they were. Every way a
 * listing's photo comes in goes through it: the site's bytes, the upload link, an address, an import.
 */
export interface IPhotoNormaliser {
  normalise(file: { type: ListingPhotoType; bytes: Uint8Array }): Promise<IResult<NormalisedPhoto>>;
}
