import sharp, { type Metadata } from 'sharp';

import { IResult, Result } from '@Architecture/Domain';

import { InvalidPhotoContent } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { ListingPhotoFile, ListingPhotoType } from '@Contexts/Listings/Domain/Listing/ListingPhotoFile';
import { IPhotoNormaliser, NormalisedPhoto } from '@Contexts/Listings/Application/Ports/IPhotoNormaliser';

/** The quality a JPEG or a WebP is written at when it has to be written again: close to the original, for a listing's photos. */
const QUALITY = 90;

/**
 * The photos normalised with sharp (libvips), ADR 132. The header is read first, without decoding (`metadata()`), and the limits of the
 * listing are held there; the decoder is bounded too (`limitInputPixels`), so that a header that lies cannot make it decode more. The
 * whole image is then decoded once, to prove it is one (a truncated or corrupted file fails here). Only an image that carries an
 * orientation or metadata is written again — upright, in its own type, with no metadata kept, since sharp drops it unless asked to keep
 * it; any other is answered as it was sent.
 */
export class SharpPhotoNormaliser implements IPhotoNormaliser {
  async normalise({ type, bytes }: { type: ListingPhotoType; bytes: Uint8Array }): Promise<IResult<NormalisedPhoto>> {
    const input = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const options = { limitInputPixels: ListingPhotoFile.MAX_PIXELS, failOn: 'error' as const };

    let header: Metadata;
    try {
      header = await sharp(input, options).metadata();
    } catch {
      return Result.fail(new InvalidPhotoContent());
    }
    const width = header.width ?? 0;
    const height = header.height ?? 0;
    const allowed = ListingPhotoFile.dimensionsAllowed(width, height);
    if (allowed.isFailure()) return allowed;
    if (header.pages !== undefined && header.pages > 1) return Result.fail(new InvalidPhotoContent());

    try {
      await sharp(input, options).raw().toBuffer();
    } catch {
      return Result.fail(new InvalidPhotoContent());
    }

    const oriented = header.orientation !== undefined && header.orientation !== 1;
    const carriesMetadata = Boolean(header.exif || header.xmp || header.iptc || oriented);
    if (!carriesMetadata) return Result.ok({ bytes, type, width, height });

    try {
      const image = sharp(input, options).rotate();
      const output =
        type === 'image/jpeg'
          ? image.jpeg({ quality: QUALITY, mozjpeg: true })
          : type === 'image/png'
            ? image.png()
            : image.webp({ quality: QUALITY });
      const { data, info } = await output.toBuffer({ resolveWithObject: true });
      return Result.ok({ bytes: new Uint8Array(data), type, width: info.width, height: info.height });
    } catch {
      return Result.fail(new InvalidPhotoContent());
    }
  }
}
