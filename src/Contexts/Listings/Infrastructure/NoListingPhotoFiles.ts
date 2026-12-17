import { IResult, Result } from '@Architecture/Domain';

import { IListingPhotoFiles } from '@Contexts/Listings/Application/Ports/IListingPhotoFiles';
import { PhotosNotConfigured } from '@Contexts/Listings/Application/PhotoExceptions';

/**
 * The object store when a server has none (`GCS_PHOTOS_BUCKET` unset and no local stand-in): adding a photo is refused by name, and
 * the server runs on; a removal's reaction fails the same way and waits (feature listing-photos, ADR 108).
 */
export class NoListingPhotoFiles implements IListingPhotoFiles {
  async put(): Promise<IResult<{ url: string }>> {
    return Result.fail(new PhotosNotConfigured());
  }

  async read(): Promise<IResult<null>> {
    return Result.fail(new PhotosNotConfigured());
  }

  async remove(): Promise<IResult<undefined>> {
    return Result.fail(new PhotosNotConfigured());
  }
}
