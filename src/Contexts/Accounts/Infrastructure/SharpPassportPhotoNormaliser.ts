import sharp, { type Metadata } from 'sharp';

import { IResult, Result } from '@Architecture/Domain';

import { PassportPhotoRefused } from '@Contexts/Accounts/Domain/Passport/PassportExceptions';
import { PassportPhotoFile, PassportPhotoType } from '@Contexts/Accounts/Domain/Passport/PassportPhotoFile';
import {
  IPassportPhotoNormaliser,
  NormalisedPassportPhoto,
} from '@Contexts/Accounts/Application/Ports/IPassportPhotoNormaliser';

/** The most pixels a side a passport photo is kept at, and the quality of its JPEG. */
const SIDE = 480;
const QUALITY = 85;

/**
 * The passport photos normalised with sharp (libvips), ADR 145. The header is read first, without decoding, and its size held to
 * the passport's limits; the decoder is bounded too, so a header that lies cannot make it decode more. The image is then turned
 * upright, made at most 480 pixels a side and written as a JPEG with no metadata: sharp drops it unless asked to keep it.
 */
export class SharpPassportPhotoNormaliser implements IPassportPhotoNormaliser {
  async normalise({
    bytes,
  }: {
    type: PassportPhotoType;
    bytes: Uint8Array;
  }): Promise<IResult<NormalisedPassportPhoto>> {
    const input = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const max = PassportPhotoFile.MAX_SIDE;
    const options = { limitInputPixels: max * max, failOn: 'error' as const };

    let header: Metadata;
    try {
      header = await sharp(input, options).metadata();
    } catch {
      return Result.fail(new PassportPhotoRefused('content'));
    }
    const allowed = PassportPhotoFile.dimensionsAllowed(header.width ?? 0, header.height ?? 0);
    if (allowed.isFailure()) return allowed;
    if (header.pages !== undefined && header.pages > 1) return Result.fail(new PassportPhotoRefused('content'));

    try {
      const { data, info } = await sharp(input, options)
        .rotate()
        .resize(SIDE, SIDE, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: QUALITY, mozjpeg: true })
        .toBuffer({ resolveWithObject: true });
      return Result.ok({ bytes: new Uint8Array(data), type: 'image/jpeg', width: info.width, height: info.height });
    } catch {
      return Result.fail(new PassportPhotoRefused('content'));
    }
  }
}
