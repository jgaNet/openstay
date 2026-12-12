import { createHash } from 'node:crypto';

/** What binds an approval to a publication (ADR 100): the listing's terms as they are published; a term changed since voids it. */
export interface ListingBindingContent {
  id: string;
  status: string;
  city: string;
  country: string;
  capacity: number;
  nightlyPrice: number | null;
  cleaningFee: number;
  currency: string;
  cancellationPolicy: string;
  minNights: number;
  maxNights: number;
  bookingMode: string;
  touristTax: number;
  /** Whether the search shows it; `null` to a reader who is not its host side, read as listed. */
  visibility: string | null;
  /** The longest stay of a free listing; `null` or absent for a paid one (the free-hosting storm). */
  freeMaxNights?: number | null;
  /** Whether the host of a free listing asks for a verified card; absent or false otherwise. */
  freeCardRequired?: boolean;
  /** What the listing is as an event venue; `null` or absent for a home (the event-venues storm). */
  eventVenue?: { attendees: number; sleeps: number; eventTypes: string[]; deposit: number } | null;
}

/**
 * The digest of a listing's terms: a SHA-256, in hex, of its binding content in a fixed order. The title and the description
 * are not in it, since the reader's language varies them; a price, a policy, a limit or a mode changed between the approval and
 * the publication is another digest, and the approval is void (ADR 100). An unlisted listing's digest says so, so that the host
 * approves its publication knowing it will not show in the search; a listed one's is the digest it had before the choice existed
 * (the unlisted-listing storm). Answered with the listing, and recomputed by the handler that uses the approval.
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
    ...(content.visibility === 'unlisted' ? ['unlisted'] : []),
    // A free listing's digest says so, so that the host approves knowing it is offered for nothing; a paid one's is unchanged.
    ...(content.freeMaxNights ? [`free:${content.freeMaxNights}`] : []),
    // A host who asks for a verified card approves knowing it; a listing that asks none keeps the digest it had.
    ...(content.freeMaxNights && content.freeCardRequired ? ['card'] : []),
    // A venue's digest says what it receives and the deposit it asks; a home keeps the digest it had (the event-venues storm).
    ...(content.eventVenue
      ? [
          `venue:${content.eventVenue.attendees}:${content.eventVenue.sleeps}:${content.eventVenue.eventTypes.join(',')}:${content.eventVenue.deposit}`,
        ]
      : []),
  ].join('\n');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
