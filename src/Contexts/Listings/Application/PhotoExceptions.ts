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

/** An address Port Ouvert may not fetch a photo from: not https, or a host that is not public (local, private or link-local). */
export class PhotoUrlNotAllowed extends Exception {
  constructor(url: string, reason: string, uploadPage?: string) {
    super({
      service: 'Listings',
      type: 'PhotoUrlNotAllowed',
      message: 'A photo is fetched from a public https address only' + onTheSite(uploadPage),
      context: { url, reason, ...(uploadPage && { uploadPage }) },
    });
  }
}

/** An address Port Ouvert could not fetch a photo from: no answer in time, a refusal, or more than 10 MB. */
export class PhotoUnreachable extends Exception {
  constructor(url: string, reason: string, uploadPage?: string) {
    super({
      service: 'Listings',
      type: 'PhotoUnreachable',
      message: 'The address did not give a photo of 10 MB at most in time' + onTheSite(uploadPage),
      context: { url, reason, ...(uploadPage && { uploadPage }) },
    });
  }
}

/** What the host can do instead, when the refusal knows the page: send the photo from their device on the site. */
const onTheSite = (uploadPage?: string): string =>
  uploadPage ? `. The host can upload the photo from their device on ${uploadPage}` : '';

/**
 * A photo that could not be fetched from the address an assistant gave, with the page the host uploads it on themselves: the way
 * that is left when the photo is not at a public https address (a file in the conversation, a private link). Any other refusal is
 * answered as it is.
 */
export function withUploadPage(error: unknown, uploadPage: string): unknown {
  if (error instanceof PhotoUrlNotAllowed || error instanceof PhotoUnreachable) {
    const { url, reason } = error.context as { url: string; reason: string };
    return error instanceof PhotoUrlNotAllowed
      ? new PhotoUrlNotAllowed(url, reason, uploadPage)
      : new PhotoUnreachable(url, reason, uploadPage);
  }
  return error;
}
