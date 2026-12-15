import { Exception } from '@Architecture/Domain';

const onThePage = (uploadPage?: string) =>
  uploadPage ? `: set it from your device on ${uploadPage}, for thirty minutes` : '';

/** An address a passport photo may not be fetched from: https only, a public host. */
export class PassportPhotoUrlNotAllowed extends Exception {
  constructor(url: string, reason: string, uploadPage?: string) {
    super({
      service: 'Accounts',
      type: 'PassportPhotoUrlNotAllowed',
      message: 'A passport photo is fetched from a public https address only' + onThePage(uploadPage),
      context: { url, reason, ...(uploadPage && { uploadPage }) },
    });
  }
}

/** An address that gave no photo in time. */
export class PassportPhotoUnreachable extends Exception {
  constructor(url: string, reason: string, uploadPage?: string) {
    super({
      service: 'Accounts',
      type: 'PassportPhotoUnreachable',
      message: 'The address did not give a photo in time' + onThePage(uploadPage),
      context: { url, reason, ...(uploadPage && { uploadPage }) },
    });
  }
}

/**
 * The same refusal, naming the page of an upload link where the traveller sets the photo from their device instead; any other
 * refusal is left as it is.
 */
export function withPassportUploadPage(error: unknown, uploadPage: string): unknown {
  if (error instanceof PassportPhotoUrlNotAllowed || error instanceof PassportPhotoUnreachable) {
    const { url, reason } = error.context as { url: string; reason: string };
    return error instanceof PassportPhotoUrlNotAllowed
      ? new PassportPhotoUrlNotAllowed(url, reason, uploadPage)
      : new PassportPhotoUnreachable(url, reason, uploadPage);
  }
  return error;
}
