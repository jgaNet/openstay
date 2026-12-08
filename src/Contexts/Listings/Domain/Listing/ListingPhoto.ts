import { ListingPhotoType } from './ListingPhotoFile';

/**
 * A photo of a listing, as the listing keeps it (feature listing-photos): what it is and where anyone reads it, never its bytes. The
 * bytes are the object store's, under `key`, the name of the object in the store (an unguessable id in it); `url` is the stable
 * public address the store serves them at; `addedAt` is an ISO 8601 instant. The order of the listing's photos is the host's, and
 * the first is the cover. A photo an import added (feature import-listing-photos) also keeps where it came from, `source` (the
 * provider's name and its id for the file, opaque here), and `sha256`, the hash of the bytes kept, so that the same file or the same
 * bytes are not added twice; a photo added another way has neither.
 */
export interface ListingPhoto {
  id: string;
  key: string;
  url: string;
  type: ListingPhotoType;
  size: number;
  addedAt: string;
  source?: string;
  sha256?: string;
}

/** Where a photo comes from, when an import adds it: an opaque source and the hash of the bytes kept (feature import-listing-photos). */
export interface ListingPhotoOrigin {
  source: string;
  sha256: string;
}

/** The most photos a listing has (feature listing-photos). */
export const MAX_LISTING_PHOTOS = 20;
