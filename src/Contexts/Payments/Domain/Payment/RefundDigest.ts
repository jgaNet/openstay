import { createHash } from 'node:crypto';

/**
 * What binds an approval to a refund (ADR 100): the booking, the amount asked, its currency, and what was still refundable of the
 * payment when the refund was previewed — a refund decided in between changes it, and the approval is void.
 */
export interface RefundBindingContent {
  bookingId: string;
  amount: number;
  currency: string;
  refundable: number;
}

/** The digest of a refund's intention: a SHA-256, in hex, of its binding content in a fixed order. Answered by the preview, recomputed by the handler. */
export function digestOfRefund(content: RefundBindingContent): string {
  const text = [content.bookingId, String(content.amount), content.currency, String(content.refundable)].join('\n');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
