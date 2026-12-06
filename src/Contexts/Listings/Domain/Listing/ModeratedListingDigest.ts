import { createHash } from 'node:crypto';

const sha256 = (lines: string[]): string => createHash('sha256').update(lines.join('\n'), 'utf8').digest('hex');

/**
 * What binds an administrator's approval of a decision on a verification request (ADR 117): the listing, when its verification was
 * asked and the documents sent with the request. A document sent or a request withdrawn or decided between the approval and the
 * decision is another digest, and the approval is void (ADR 100).
 */
export interface VerificationRequestBindingContent {
  id: string;
  verificationRequestedAt: string | Date | null;
  documentIds: readonly string[];
}

/** The digest of a verification request: a SHA-256, in hex, of its binding content in a fixed order (documents sorted). */
export function digestOfVerificationRequest(content: VerificationRequestBindingContent): string {
  const requestedAt =
    content.verificationRequestedAt === null ? '' : new Date(content.verificationRequestedAt).toISOString();
  return sha256(['verification', content.id, requestedAt, ...[...content.documentIds].sort()]);
}

/**
 * What binds an administrator's approval of a listing's reinstatement (ADR 117): the listing and its status. A listing reinstated,
 * archived or published again since is another digest, and the approval is void (ADR 100).
 */
export interface ReinstatementBindingContent {
  id: string;
  status: string;
}

/** The digest of a listing's reinstatement: a SHA-256, in hex, of its binding content in a fixed order. */
export function digestOfReinstatement(content: ReinstatementBindingContent): string {
  return sha256(['reinstatement', content.id, content.status]);
}
