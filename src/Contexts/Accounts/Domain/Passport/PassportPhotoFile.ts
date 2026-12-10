import { IResult, Result } from '@Architecture/Domain';

import { PassportPhotoRefused } from './PassportExceptions';

/** The types a passport photo may have, read from its first bytes, never from a name or from what a sender says. */
export const PASSPORT_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PassportPhotoType = (typeof PASSPORT_PHOTO_TYPES)[number];

/**
 * A photo sent for a passport (ADR 144): 1 byte to 5 MB whose first bytes say it is a JPEG, a PNG or a WebP. What it holds is
 * decoded, turned upright and stripped of its metadata by the normaliser before it is kept.
 */
export class PassportPhotoFile {
  static readonly MAX_BYTES = 5_242_880;
  /** The most pixels a side a photo has once decoded, read from its header before its pixels are. */
  static readonly MAX_SIDE = 6_000;

  private constructor(
    readonly type: PassportPhotoType,
    readonly size: number,
  ) {}

  static create(bytes: Uint8Array): IResult<PassportPhotoFile> {
    if (bytes.length < 1 || bytes.length > PassportPhotoFile.MAX_BYTES) {
      return Result.fail(new PassportPhotoRefused('size'));
    }
    const type = detect(bytes);
    if (type === null) return Result.fail(new PassportPhotoRefused('type'));
    return Result.ok(new PassportPhotoFile(type, bytes.length));
  }

  /** Whether an image of `width` × `height` pixels may be kept. */
  static dimensionsAllowed(width: number, height: number): IResult<undefined> {
    const within =
      Number.isInteger(width) &&
      Number.isInteger(height) &&
      width >= 1 &&
      height >= 1 &&
      width <= PassportPhotoFile.MAX_SIDE &&
      height <= PassportPhotoFile.MAX_SIDE;
    return within ? Result.ok() : Result.fail(new PassportPhotoRefused('dimensions'));
  }
}

function detect(bytes: Uint8Array): PassportPhotoType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes.subarray(8), [0x57, 0x45, 0x42, 0x50])) {
    return 'image/webp';
  }
  return null;
}

function startsWith(bytes: Uint8Array, prefix: number[]): boolean {
  return prefix.length <= bytes.length && prefix.every((byte, index) => bytes[index] === byte);
}
