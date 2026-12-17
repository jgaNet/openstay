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

/**
 * Only the version in force may be accepted, or the next one announced, in advance; one that does not exist is neither (request 98,
 * terms article 4.2).
 */
export class NotTheCurrentTerms extends Exception {
  constructor(version: string) {
    super({
      service: 'Accounts',
      type: 'NotTheCurrentTerms',
      message: 'Only the version of the terms in force, or the next one announced, may be accepted',
      context: { version },
    });
  }
}

/** The instant a version takes effect is an ISO 8601 date or instant, such as `2027-01-15` or `2027-01-15T00:00:00Z`. */
export class MalformedEffectiveAt extends Exception {
  constructor(effectiveAt: string) {
    super({
      service: 'Accounts',
      type: 'MalformedEffectiveAt',
      message: 'The date a version takes effect is an ISO 8601 date or instant',
      context: { effectiveAt },
    });
  }
}

/**
 * A version is announced before it takes effect (terms, article 4.2): the first one takes effect no earlier than its publication,
 * and any later one no earlier than fifteen days after it, while another version is in force. `earliest` is the first instant allowed.
 */
export class TermsNoticeTooShort extends Exception {
  constructor(effectiveAt: string, earliest: string) {
    super({
      service: 'Accounts',
      type: 'TermsNoticeTooShort',
      message: 'A new version of the terms takes effect at least 15 days after it is published',
      context: { effectiveAt, earliest },
    });
  }
}
