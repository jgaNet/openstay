import { createHash } from 'node:crypto';

/**
 * What binds an administrator's approval of a decision on a proposed setting (ADR 117, ADR 124): the proposal and whether it is still
 * waiting. A proposal decided between the approval and the decision is another digest, and the approval is void (ADR 100).
 */
export function digestOfSettingProposal(content: { id: string; decided: string | null }): string {
  return createHash('sha256')
    .update(['setting-proposal', content.id, content.decided ?? 'waiting'].join('\n'), 'utf8')
    .digest('hex');
}
