import { IResult, Result } from '@Architecture/Domain';

import {
  InvalidPhotoDimensions,
  InvalidPhotoName,
  InvalidPhotoSize,
  UnsupportedPhotoType,
} from './ExperiencePhotoExceptions';

/** The types a photo may have. The type is read from the file's first bytes, never from its name or from what a sender says. */
export const EXPERIENCE_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type ExperiencePhotoType = (typeof EXPERIENCE_PHOTO_TYPES)[number];

/**
 * A photo sent for an experience, as a file — the rules of a listing's (the experience-catalog storm): a name of 1 to 200 characters,
 * and bytes of 1 byte to 10 MB whose first bytes say what they are: `FF D8 FF` (a JPEG), the eight bytes of a PNG, or
 * `RIFF ???? WEBP` (a WebP). A PNG named `photo.pdf` is a PNG; a HEIC, a PDF or anything else is refused by name. Once decoded, it is
 * 12,000 pixels a side and 50 million pixels at most.
 */
export class ExperiencePhotoFile {
  static readonly MAX_NAME = 200;
  static readonly MAX_BYTES = 10_485_760;
  static readonly MAX_SIDE = 12_000;
  static readonly MAX_PIXELS = 50_000_000;

  private constructor(
    readonly name: string,
    readonly type: ExperiencePhotoType,
    readonly size: number,
  ) {}

  static create(name: unknown, bytes: Uint8Array): IResult<ExperiencePhotoFile> {
    if (typeof name !== 'string') return Result.fail(new InvalidPhotoName(null));
    const length = [...name].length;
    if (length < 1 || length > ExperiencePhotoFile.MAX_NAME) return Result.fail(new InvalidPhotoName(length));
    if (bytes.length < 1 || bytes.length > ExperiencePhotoFile.MAX_BYTES) {
      return Result.fail(new InvalidPhotoSize(bytes.length));
    }
    const type = detect(bytes);
    if (type === null) return Result.fail(new UnsupportedPhotoType());
    return Result.ok(new ExperiencePhotoFile(name, type, bytes.length));
  }

  /** Whether a photo of `width` × `height` pixels is within the limits, read from its header before its pixels are decoded. */
  static dimensionsAllowed(width: number, height: number): IResult<undefined> {
    const within =
      Number.isInteger(width) &&
      Number.isInteger(height) &&
      width >= 1 &&
      height >= 1 &&
      width <= ExperiencePhotoFile.MAX_SIDE &&
      height <= ExperiencePhotoFile.MAX_SIDE &&
      width * height <= ExperiencePhotoFile.MAX_PIXELS;
    return within ? Result.ok() : Result.fail(new InvalidPhotoDimensions(width, height));
  }

  /** Whether a stored type is one of the types a photo may have. */
  static isType(value: string): value is ExperiencePhotoType {
    return (EXPERIENCE_PHOTO_TYPES as readonly string[]).includes(value);
  }
}

function detect(bytes: Uint8Array): ExperiencePhotoType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  // RIFF, four bytes of length, WEBP.
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes.subarray(8), [0x57, 0x45, 0x42, 0x50])) {
    return 'image/webp';
  }
  return null;
}

function startsWith(bytes: Uint8Array, prefix: number[]): boolean {
  return prefix.length <= bytes.length && prefix.every((byte, index) => bytes[index] === byte);
}
