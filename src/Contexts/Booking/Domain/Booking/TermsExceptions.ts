import { Exception } from '@Architecture/Domain';

/** A traveller books only once they have accepted the terms in force; a booking made before any were published has none (request 98). */
export class TermsNotAccepted extends Exception {
  constructor(version: string) {
    super({
      service: 'Booking',
      type: 'TermsNotAccepted',
      message: 'Accept the current version of the terms before booking',
      context: { version },
    });
  }
}
