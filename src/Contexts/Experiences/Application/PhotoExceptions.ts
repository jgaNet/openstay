import { Exception } from '@Architecture/Domain';

/**
 * The refusals of the outside systems an experience's photos go through — the object store and the guarded fetch — named as a
 * listing's are (the experience-catalog storm).
 */

/** Without a bucket (`GCS_PHOTOS_BUCKET`, or the local stand-in) there is no object store: adding a photo is refused, and nothing else is. */
export class PhotosNotConfigured extends Exception {
  constructor() {
    super({
      service: 'Experiences',
      type: 'PhotosNotConfigured',
      message: 'No photo store is configured on this server',
    });
  }
}

/** The object store refused the request, or did not answer one that can be read; the request may be made again. */
export class PhotoStoreUnavailable extends Exception {
  constructor(reason: string) {
    super({
      service: 'Experiences',
      type: 'PhotoStoreUnavailable',
      message: 'The photo store did not complete the request; try again',
      context: { reason },
    });
  }
}

/** An address Akoste may not fetch a photo from: not https, or a host that is not public (local, private or link-local). */
export class PhotoUrlNotAllowed extends Exception {
  constructor(url: string, reason: string) {
    super({
      service: 'Experiences',
      type: 'PhotoUrlNotAllowed',
      message: 'A photo is fetched from a public https address only',
      context: { url, reason },
    });
  }
}

/** An address Akoste could not fetch a photo from: no answer in time, or a refusal. */
export class PhotoUnreachable extends Exception {
  constructor(url: string, reason: string) {
    super({
      service: 'Experiences',
      type: 'PhotoUnreachable',
      message: 'The address did not give a photo of 10 MB at most in time',
      context: { url, reason },
    });
  }
}
