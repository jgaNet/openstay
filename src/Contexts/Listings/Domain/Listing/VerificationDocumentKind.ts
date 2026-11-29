import { IResult, Result } from '@Architecture/Domain';

import { InvalidVerificationDocumentKind } from './ListingExceptions';

/** The two documents a verification request is made of: the host's identity, and a proof of the home (feature 106). */
export const VERIFICATION_DOCUMENT_KINDS = ['identity', 'home'] as const;
export type VerificationDocumentKindName = (typeof VERIFICATION_DOCUMENT_KINDS)[number];

/**
 * The kind of a verification document: `identity` (an identity card, a passport) or `home` (a property tax notice, an energy
 * bill, a lease with the owner's consent). Any other word is refused; a request needs one document of each kind.
 */
export class VerificationDocumentKind {
  private constructor(readonly name: VerificationDocumentKindName) {}

  static create(name: unknown): IResult<VerificationDocumentKind> {
    if (!VerificationDocumentKind.isKind(name)) return Result.fail(new InvalidVerificationDocumentKind(name));
    return Result.ok(new VerificationDocumentKind(name));
  }

  /** Whether a stored word is one of the kinds. */
  static isKind(value: unknown): value is VerificationDocumentKindName {
    return typeof value === 'string' && (VERIFICATION_DOCUMENT_KINDS as readonly string[]).includes(value);
  }

  equals(other: VerificationDocumentKind): boolean {
    return this.name === other.name;
  }
}
