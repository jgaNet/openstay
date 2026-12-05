import { createHash } from 'node:crypto';

/**
 * What binds an approval to a change of a booking's dates (ADR 100): the booking as it is — its status, its dates, its total — and
 * what it would become — the new dates and the new total, in its currency. A booking that changed in between, a term or a price
 * that changed what the new stay costs, gives another digest, and the approval bound to the earlier one is void.
 */
export interface DateChangeBindingContent {
  bookingId: string;
  status: string;
  checkIn: string;
  checkOut: string;
  total: number;
  currency: string;
  newCheckIn: string;
  newCheckOut: string;
  newTotal: number;
}

/** The digest of a change of dates: a SHA-256, in hex, of its binding content in a fixed order. Answered by the preview, recomputed by the handler. */
export function digestOfDateChange(content: DateChangeBindingContent): string {
  const text = [
    content.bookingId,
    content.status,
    content.checkIn,
    content.checkOut,
    String(content.total),
    content.currency,
    content.newCheckIn,
    content.newCheckOut,
    String(content.newTotal),
  ].join('\n');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
