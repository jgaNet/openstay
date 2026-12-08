import { CommandEvent } from '@Architecture/Domain';

/**
 * A file an import is given (feature import-listing-photos): the provider that holds it and its id for the file, which together are
 * the photo's source and never change; the temporary address it is read from, which is neither kept nor written anywhere; and,
 * optionally, its name.
 */
export interface PhotoImportFile {
  provider: string;
  fileId: string;
  url: string;
  name?: string;
}

/** The host's assistant imports one to twenty files into a listing, each answered on its own (feature import-listing-photos). */
export class ImportListingPhotosCommandEvent extends CommandEvent<{ listingId: string; photos: PhotoImportFile[] }> {}
