/** A calendar day as the notices carry it (YYYY-MM-DD). */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Where a host reads the bookings a notice is about: the page of the bookings they received (`host-bookings/`), on the stay's
 * nights when the notice names them (its check-in and check-out, or the nights a calendar conflict covers), so that the stay is in
 * the range the page shows; the page's own range otherwise; and the booking itself, as the anchor the page opens it at
 * (`#<booking id>`), when the notice names one. Never the host's dashboard (`host/`), which lists listings, not stays.
 */
export function hostBookingsPath(notice: object): string {
  const { checkIn, checkOut, from, to, bookingId } = notice as Record<string, unknown>;
  const start = checkIn ?? from;
  const end = checkOut ?? to;
  const range =
    typeof start === 'string' && typeof end === 'string' && DAY.test(start) && DAY.test(end) && start < end
      ? `?from=${start}&to=${end}`
      : '';
  const anchor = typeof bookingId === 'string' && bookingId ? `#${encodeURIComponent(bookingId)}` : '';
  return `host-bookings/${range}${anchor}`;
}
