import { createHash } from 'node:crypto';

/** What binds an approval to a publication (ADR 100): the listing's terms as they are published; a term changed since voids it. */
export interface ListingBindingContent {
  id: string;
  status: string;
  city: string;
  country: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  currency: string;
  cancellationPolicy: string;
  minNights: number;
  maxNights: number;
  bookingMode: string;
  touristTax: number;
}

/**
 * The digest of a listing's terms: a SHA-256, in hex, of its binding content in a fixed order. The title and the description
 * are not in it, since the reader's language varies them; a price, a policy, a limit or a mode changed between the approval and
 * the publication is another digest, and the approval is void (ADR 100). Answered with the listing, and recomputed by the
 * handler that uses the approval.
 */
export function digestOfListing(content: ListingBindingContent): string {
  const text = [
    content.id,
    content.status,
    content.city,
    content.country,
    String(content.capacity),
    String(content.nightlyPrice),
    String(content.cleaningFee),
    content.currency,
    content.cancellationPolicy,
    String(content.minNights),
    String(content.maxNights),
    content.bookingMode,
    String(content.touristTax),
  ].join('\n');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
