import { createHash } from 'node:crypto';

/**
 * What binds an approval to a decision on a payment (ADR 100) — declaring it paid directly, confirming its transfer: the booking,
 * the payment's status, its amount and currency, what was refunded, and where its proof of transfer stands. A payment that moved
 * in between gives another digest, and the approval is void.
 */
export interface PaymentBindingContent {
  bookingId: string;
  status: string;
  amount: number;
  currency: string;
  refunded: number;
  transferStatus: string | null;
}

/** The digest of a payment as it stands: a SHA-256, in hex, of its binding content in a fixed order. Answered by the payment's read, recomputed by the handlers. */
export function digestOfPayment(content: PaymentBindingContent): string {
  const text = [
    content.bookingId,
    content.status,
    String(content.amount),
    content.currency,
    String(content.refunded),
    content.transferStatus ?? '',
  ].join('\n');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
