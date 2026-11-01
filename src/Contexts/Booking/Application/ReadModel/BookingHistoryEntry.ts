import { BookingStatus, HistoryStatus, statusShownAt } from '@Contexts/Booking/Domain/Booking/Booking';

/**
 * One change of a booking's state as the traveller and the host read it (ADR 10): the status it changed to, the account that made
 * the change (`null` when nobody did) and when. The history is read oldest first, in the order the changes happened.
 */
export interface BookingHistoryEntry {
  status: HistoryStatus;
  by: string | null;
  at: string;
}

/**
 * The history as it shows now: a request whose time is up reads as expired whether or not the sweep has recorded it (ADR 8), so the
 * read side appends that expiry, at the moment the request's time ran out, to what was stored (ADR 10). Once the sweep has recorded
 * it, the stored entry is the one shown, and it is the same moment.
 */
export function historyShownAt(
  history: BookingHistoryEntry[],
  booking: { status: BookingStatus; expiresAt: string | null },
  at: string,
): BookingHistoryEntry[] {
  const expiredUnrecorded =
    booking.status === 'requested' && booking.expiresAt !== null && statusShownAt(booking, at) === 'expired';
  return expiredUnrecorded ? [...history, { status: 'expired', by: null, at: booking.expiresAt as string }] : history;
}
