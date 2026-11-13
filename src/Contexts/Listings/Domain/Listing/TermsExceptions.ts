import { Exception } from '@Architecture/Domain';

/** A host publishes only once they have accepted the terms in force (request 98). */
export class TermsNotAccepted extends Exception {
  constructor(version: string) {
    super({
      service: 'Listings',
      type: 'TermsNotAccepted',
      message: 'Accept the current version of the terms before publishing a listing',
      context: { version },
    });
  }
}
