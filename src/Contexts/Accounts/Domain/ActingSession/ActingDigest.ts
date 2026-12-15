import { createHash } from 'node:crypto';

/**
 * What binds an approval to act as an account (ADR 158): the account, by its id and its email as the administrator found it. The
 * reason is the approval's argument, read by the administrator on the page and held to the command by the approval itself.
 */
export interface ActingBindingContent {
  accountId: string;
  email: string;
}

/** The digest of acting as an account: a SHA-256, in hex, of its binding content in a fixed order. Answered with the account found, recomputed by the handler. */
export function digestOfActing(content: ActingBindingContent): string {
  const text = ['acting', content.accountId, content.email].join('\n');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
