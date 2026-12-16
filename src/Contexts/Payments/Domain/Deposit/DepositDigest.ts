import { createHash } from 'node:crypto';

/**
 * What binds an approval to waiving a deposit (ADR 100): the booking, the deposit's amount and currency, where it stands and why its
 * hold failed. A deposit that moved in between (held at last, released) gives another digest, and the approval is void.
 */
export interface DepositBindingContent {
  bookingId: string;
  amount: number;
  currency: string;
  status: string;
  failure: string | null;
}

/** The digest of a deposit as it stands: a SHA-256, in hex, of its binding content in a fixed order. Answered by the deposit's read, recomputed by the handler. */
export function digestOfDeposit(content: DepositBindingContent): string {
  const text = [
    content.bookingId,
    String(content.amount),
    content.currency,
    content.status,
    content.failure ?? '',
  ].join('\n');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
