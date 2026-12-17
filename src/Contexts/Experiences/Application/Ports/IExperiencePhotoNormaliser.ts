import { IResult } from '@Architecture/Domain';

import { ExperiencePhotoType } from '@Contexts/Experiences/Domain/Experience/ExperiencePhotoFile';

/** A photo once normalised: the bytes to keep, their type, and the size of the image they hold, upright. */
export interface NormalisedExperiencePhoto {
  bytes: Uint8Array;
  type: ExperiencePhotoType;
  width: number;
  height: number;
}

/**
 * What a photo becomes before it is kept (the experience-catalog storm: normalised and stripped of metadata, as an imported listing
 * photo), the port an image library answers. Given bytes whose type was already read from them, it reads the image's size from its
 * header and refuses one past the limits (`InvalidPhotoDimensions`, `ExperiencePhotoFile.dimensionsAllowed`) before decoding a pixel,
 * refuses bytes that do not decode (`InvalidPhotoContent`), turns the image upright when it carries an orientation, and strips its
 * metadata (EXIF, GPS, XMP), in its own type. Bytes with no orientation and no metadata are answered as they were given.
 */
export interface IExperiencePhotoNormaliser {
  normalise(file: { type: ExperiencePhotoType; bytes: Uint8Array }): Promise<IResult<NormalisedExperiencePhoto>>;
}
