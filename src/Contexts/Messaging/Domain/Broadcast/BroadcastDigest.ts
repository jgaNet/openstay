import { createHash } from 'node:crypto';

/**
 * What binds an administrator's approval of a message to a group (ADR 100, ADR 133): the audience's kind, the chosen accounts in any
 * order, and the text as written. Another audience or another word is another digest, and the approval is void for it.
 */
export function digestOfBroadcast(content: { kind: string; accountIds: string[]; text: string }): string {
  const text = ['broadcast', content.kind, [...new Set(content.accountIds)].sort().join(','), content.text].join('\n');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
