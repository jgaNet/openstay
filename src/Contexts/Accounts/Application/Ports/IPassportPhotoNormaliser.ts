import { IResult } from '@Architecture/Domain';

import { PassportPhotoType } from '@Contexts/Accounts/Domain/Passport/PassportPhotoFile';

/** A passport photo once normalised: the bytes to keep, their type, and the size of the image they hold, upright. */
export interface NormalisedPassportPhoto {
  bytes: Uint8Array;
  type: 'image/jpeg';
  width: number;
  height: number;
}

/**
 * What a photo becomes before it is kept on a passport (ADR 144), the port an image library answers: its size read from its header
 * and held to `PassportPhotoFile.dimensionsAllowed` before a pixel is decoded, bytes that do not decode refused
 * (`PassportPhotoRefused`), then turned upright, made at most 480 pixels a side, stripped of every metadata (EXIF, GPS, XMP) and
 * written as a JPEG: one size and one format for every passport.
 */
export interface IPassportPhotoNormaliser {
  normalise(file: { type: PassportPhotoType; bytes: Uint8Array }): Promise<IResult<NormalisedPassportPhoto>>;
}
