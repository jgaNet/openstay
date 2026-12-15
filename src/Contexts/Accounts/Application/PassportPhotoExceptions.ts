import { Exception } from '@Architecture/Domain';

/** An address a passport photo may not be fetched from: https only, a public host. */
export class PassportPhotoUrlNotAllowed extends Exception {
  constructor(url: string, reason: string) {
    super({
      service: 'Accounts',
      type: 'PassportPhotoUrlNotAllowed',
      message: 'A passport photo is fetched from a public https address only',
      context: { url, reason },
    });
  }
}

/** An address that gave no photo in time. */
export class PassportPhotoUnreachable extends Exception {
  constructor(url: string, reason: string) {
    super({
      service: 'Accounts',
      type: 'PassportPhotoUnreachable',
      message: 'The address did not give a photo in time',
      context: { url, reason },
    });
  }
}
