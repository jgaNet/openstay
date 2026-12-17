import { Exception } from '@Architecture/Domain';

/**
 * The refusals of an experience's photos (the experience-catalog storm: photos work as a listing's, and the decisions of the
 * listing-photos and import-listing-photos storms stand). Each has the name a listing's refusal of the same rule has.
 */

/** A photo's name is 1 to 200 characters. */
export class InvalidPhotoName extends Exception {
  constructor(length: number | null) {
    super({
      service: 'Experiences',
      type: 'InvalidPhotoName',
      message: 'A photo name is 1 to 200 characters',
      context: { length },
    });
  }
}

/** A photo is 1 byte to 10 MB. */
export class InvalidPhotoSize extends Exception {
  constructor(size: number) {
    super({
      service: 'Experiences',
      type: 'InvalidPhotoSize',
      message: 'A photo is 1 byte to 10 MB',
      context: { size },
    });
  }
}

/** A photo is a JPEG, a PNG or a WebP, read from its first bytes: a HEIC, a PDF or anything else is refused. */
export class UnsupportedPhotoType extends Exception {
  constructor() {
    super({
      service: 'Experiences',
      type: 'UnsupportedPhotoType',
      message: 'A photo is a JPEG, a PNG or a WebP',
    });
  }
}

/** A photo is 12,000 pixels a side and 50 million pixels at most, read before it is decoded. */
export class InvalidPhotoDimensions extends Exception {
  constructor(width: number, height: number) {
    super({
      service: 'Experiences',
      type: 'InvalidPhotoDimensions',
      message: 'A photo is 12,000 pixels a side and 50 million pixels at most',
      context: { width, height },
    });
  }
}

/** A file whose first bytes say it is a photo, but that does not decode as one: corrupted or truncated. */
export class InvalidPhotoContent extends Exception {
  constructor() {
    super({
      service: 'Experiences',
      type: 'InvalidPhotoContent',
      message: 'The file is not a readable image; it may be corrupted or incomplete',
    });
  }
}

/** An experience has twenty photos at most. */
export class TooManyPhotos extends Exception {
  constructor(max: number) {
    super({
      service: 'Experiences',
      type: 'TooManyPhotos',
      message: `An experience has ${max} photos at most`,
      context: { max },
    });
  }
}

/** A new order of the photos names each photo of the experience once, and no other. */
export class InvalidPhotoOrder extends Exception {
  constructor(photoIds: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidPhotoOrder',
      message: 'The order names each photo of the experience once, and no other',
      context: { photoIds },
    });
  }
}

/** The photo named is not one of the experience's. */
export class PhotoNotFound extends Exception {
  constructor(photoId: string) {
    super({
      service: 'Experiences',
      type: 'PhotoNotFound',
      message: 'The experience has no such photo',
      context: { photoId },
    });
  }
}

/** An import names one file at least and twenty at most, each with its provider, its id and an address to read it from. */
export class InvalidPhotoImport extends Exception {
  constructor(reason: string) {
    super({
      service: 'Experiences',
      type: 'InvalidPhotoImport',
      message: 'An import names 1 to 20 files, each with its id and an address to read it from',
      context: { reason },
    });
  }
}
