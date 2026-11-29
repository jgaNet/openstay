import { createHash } from 'node:crypto';

import { QuoteLine, totalOf } from './QuoteReadModels';

/** What binds an approval to a quote (ADR 100): the content a person approves, and whose change voids the approval. */
export interface QuoteBindingContent {
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  children: number;
  lines: QuoteLine[];
  currency: string;
  cancellationPolicy: string;
  code: string | null;
}

/**
 * The digest of a quote: a SHA-256, in hex, of its binding content in a fixed order — the listing, the dates, the guests and the
 * children, the total and its currency, the cancellation policy, the promotion code. A quote never changes, so a digest that
 * differs is another quote; an approval bound to one quote is void for every other (ADR 100). Answered with the quote, and
 * recomputed by the handler that uses the approval.
 */
export function digestOfQuote(quote: QuoteBindingContent): string {
  const content = [
    quote.listingId,
    quote.checkIn,
    quote.checkOut,
    String(quote.guests),
    String(quote.children),
    String(totalOf(quote.lines)),
    quote.currency,
    quote.cancellationPolicy,
    quote.code ?? '',
  ].join('\n');
  return createHash('sha256').update(content, 'utf8').digest('hex');
}
