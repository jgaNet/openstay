import { Exception } from '@Architecture/Domain';

/** A version name is 1 to 20 letters, digits, dots or dashes, such as `2026.1` or `v-2`, and is never changed (request 98). */
export class MalformedTermsVersion extends Exception {
  constructor(version: string) {
    super({
      service: 'Accounts',
      type: 'MalformedTermsVersion',
      message: 'A version is 1 to 20 letters, digits, dots or dashes',
      context: { version },
    });
  }
}

/** The text of the terms is 1 to 100,000 characters (request 98). */
export class TermsTextLength extends Exception {
  constructor(length: number) {
    super({
      service: 'Accounts',
      type: 'TermsTextLength',
      message: 'The terms are 1 to 100,000 characters',
      context: { length },
    });
  }
}

/** A version already published is refused: a version never changes (request 98). */
export class TermsVersionExists extends Exception {
  constructor(version: string) {
    super({
      service: 'Accounts',
      type: 'TermsVersionExists',
      message: 'This version of the terms is published already',
      context: { version },
    });
  }
}

/** Only the current version of the terms may be accepted; one that does not exist is not current (request 98). */
export class NotTheCurrentTerms extends Exception {
  constructor(version: string) {
    super({
      service: 'Accounts',
      type: 'NotTheCurrentTerms',
      message: 'Only the current version of the terms may be accepted',
      context: { version },
    });
  }
}
