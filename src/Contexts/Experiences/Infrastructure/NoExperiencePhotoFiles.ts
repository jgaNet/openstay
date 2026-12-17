import { IResult, Result } from '@Architecture/Domain';

import { IExperiencePhotoFiles } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFiles';
import { PhotosNotConfigured } from '@Contexts/Experiences/Application/PhotoExceptions';

/**
 * The object store when a server has none (`GCS_PHOTOS_BUCKET` unset and no local stand-in): adding a photo to an experience is
 * refused by name, and the server runs on; a removal's reaction fails the same way and waits (the experience-catalog storm).
 */
export class NoExperiencePhotoFiles implements IExperiencePhotoFiles {
  async put(): Promise<IResult<{ url: string }>> {
    return Result.fail(new PhotosNotConfigured());
  }

  async remove(): Promise<IResult<undefined>> {
    return Result.fail(new PhotosNotConfigured());
  }
}
