import { createHash } from 'node:crypto';

/** What binds an approval to a proposal of bank details (ADR 100): the proposal, its host, and the IBAN and holder it carries. */
export interface BankDetailsProposalBindingContent {
  proposalId: string;
  hostId: string;
  iban: string;
  holder: string;
}

/** The digest of a proposal: a SHA-256, in hex, of its binding content in a fixed order. Answered with the proposal, recomputed by the handler. */
export function digestOfBankDetailsProposal(content: BankDetailsProposalBindingContent): string {
  const text = [content.proposalId, content.hostId, content.iban, content.holder].join('\n');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
