import { S, words, type AkosteClient, type Answer, type CallOptions } from '@web/lib/akoste';

/** A booking of mine, as GET /bookings/mine and GET /bookings/{id} answer it. */
export type MyBooking = {
  id: string;
  listingId: string;
  status: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  children?: number;
  total: number;
  currency: string;
  madeAt?: string;
  paidAt?: string | null;
  paidBy?: string | null;
  expiresAt?: string;
  introduction?: string;
  cancellationPolicy?: string;
  lines?: { label: string; amount: number; for?: string }[];
  cancellation?: { by: string; at: string } | null;
  refund?: { status: string; amount: number } | null;
  event?: { type: string; attendees: number; sleepers: number; deposit?: number } | null;
  payment?: {
    status: string;
    dueBy?: string;
    actionUrl?: string;
    fee?: number;
    refunded?: number;
    disputed?: boolean;
    transfer?: { status: string; proof: { name: string }; at: string } | null;
  } | null;
};

/** What api.js offers the bookings page beyond the client every page reads (web/static/api.js). */
export type BookingsClient = Omit<AkosteClient, 'callKept'> & {
  callKept<T = unknown>(path: string, options?: CallOptions): Promise<Answer<T> & { offline?: string }>;
  lineLabel(label: string, locale: string): string;
  assistantOf(name: string | null): { name: string; home: string } | null;
  returnTo: { take(booking: string): { client: string | null } | null };
};
export const B = (): BookingsClient => S() as unknown as BookingsClient;

/** The reader's own day, `offset` days from today, written YYYY-MM-DD. */
export function localDay(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const nights = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
export const plural = (n: number, word: string) => `${n} ${n > 1 ? word : word.replace(/s$/, '')}`;

/** Where a confirmed stay is, by the reader's own day: `ongoing` from its check-in day to the day before it leaves, `soon` the day before it begins; '' otherwise. */
export function stayState(b: MyBooking): string {
  if (b.status !== 'confirmed') return '';
  const today = localDay(0);
  if (b.checkIn <= today && today < b.checkOut) return 'ongoing';
  if (b.checkIn === localDay(1)) return 'soon';
  return '';
}

/** Where a confirmed booking's payment is, as the list reads it: paid, declared paid by the host, or still to pay; '' otherwise. */
export function payState(b: MyBooking): string {
  if (b.status !== 'confirmed' || !(b.total > 0)) return '';
  if (b.paidAt) return b.paidBy === 'direct' ? 'declared' : 'paid';
  return b.payment ? b.payment.status : 'due';
}

/** The status a booking reads as: a confirmed stay over and settled (paid, declared paid, or free) reads `ended`. */
export function shownStatus(b: MyBooking): string {
  if (b.status !== 'confirmed' || b.checkOut > localDay(0)) return b.status;
  const settled = !(b.total > 0) || ['paid', 'declared'].includes(payState(b));
  return settled ? 'ended' : b.status;
}

/** Whether the stay is in its review window, as the page reads it: confirmed, from its check-out day up to 14 days after it. */
export const reviewable = (b: MyBooking) =>
  b.status === 'confirmed' && b.checkOut <= localDay(0) && b.checkOut >= localDay(-14);

const listings = new Map<string, { title?: string; city?: string } | null>();
/**
 * A listing's name and city (GET /listings/{id}, kept for offline), read once per page, as the signed-in traveller: a listing
 * only some accounts see (a test listing, ADR 212) answers its own traveller, where an anonymous read would answer 404.
 */
export async function listingName(id: string): Promise<string> {
  const T = words();
  if (!listings.has(id)) {
    const auth = S().token.get();
    const r = await B()
      .callKept<{ title?: string; city?: string }>('/listings/' + encodeURIComponent(id), { auth })
      .catch(() => ({ status: 0, data: null }));
    listings.set(id, r.status === 200 && r.data ? r.data : null);
  }
  const l = listings.get(id);
  return l ? `${l.title || T.aListing}${l.city ? ', ' + l.city : ''}` : T.aListing;
}
