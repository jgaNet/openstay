import { createHash } from 'node:crypto';

/**
 * What binds an approval to the confirmation of an arrival (ADR 100): the booking, its status, whether it is paid, and how its
 * arrival stands. A booking that moved in between (cancelled, refunded, its arrival presumed) gives another digest, and the
 * approval is void.
 */
export interface ArrivalBindingContent {
  bookingId: string;
  status: string;
  paid: boolean;
  arrival: string | null;
}

/** The digest of an arrival as it stands: a SHA-256, in hex, of its binding content in a fixed order. Answered by the arrival's read, recomputed by the handler. */
export function digestOfArrival(content: ArrivalBindingContent): string {
  const text = [content.bookingId, content.status, content.paid ? 'paid' : 'unpaid', content.arrival ?? ''].join('\n');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
