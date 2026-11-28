import { Exception } from '@Architecture/Domain';

/** A statement's range runs from a day to a later one, both written YYYY-MM-DD, and `to` is not part of it (ADR 39). */
export class InvalidStatementRange extends Exception {
  constructor(from: unknown, to: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidStatementRange',
      message: 'A statement runs from a day to a later one, both written YYYY-MM-DD',
      context: { from: String(from), to: String(to) },
    });
  }
}
