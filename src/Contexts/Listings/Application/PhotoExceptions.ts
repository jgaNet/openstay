import { Exception } from '@Architecture/Domain';

/** Without a bucket (`GCS_PHOTOS_BUCKET`, or the local stand-in) there is no object store: adding a photo is refused, and nothing else is. */
export class PhotosNotConfigured extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'PhotosNotConfigured',
      message: 'No photo store is configured on this server',
    });
  }
}

/** The object store refused the request, or did not answer one that can be read; the request may be made again. */
export class PhotoStoreUnavailable extends Exception {
  constructor(reason: string) {
    super({
      service: 'Listings',
      type: 'PhotoStoreUnavailable',
      message: 'The photo store did not complete the request; try again',
      context: { reason },
    });
  }
}

/** An address OpenStay may not fetch a photo from: not https, or a host that is not public (local, private or link-local). */
export class PhotoUrlNotAllowed extends Exception {
  constructor(url: string, reason: string) {
    super({
      service: 'Listings',
      type: 'PhotoUrlNotAllowed',
      message: 'A photo is fetched from a public https address only',
      context: { url, reason },
    });
  }
}

/** An address OpenStay could not fetch a photo from: no answer in time, a refusal, or more than 10 MB. */
export class PhotoUnreachable extends Exception {
  constructor(url: string, reason: string) {
    super({
      service: 'Listings',
      type: 'PhotoUnreachable',
      message: 'The address did not give a photo of 10 MB at most in time',
      context: { url, reason },
    });
  }
}
