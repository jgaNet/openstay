import { Pill } from '@web/components/atoms/Pill';
import { S, words } from '@web/lib/akoste';
import { nights, payState, plural, shownStatus, stayState, type MyBooking } from '@web/lib/myBookings';

/** A booking's status in a pill, in the page's words, its kind as its class (`pay-paid`, `stay-soon`, or the status). */
export function BookingPill({ status, kind }: { status: string; kind?: string }) {
  return <Pill kind={kind || status}>{words().status[status] || status}</Pill>;
}

/** One booking as a row of my bookings (the site's former bookings.js): its stay, when it was made, its price and its pills. */
export function BookingRow({ booking: b, name }: { booking: MyBooking; name: string }) {
  const T = words();
  const paid = payState(b);
  const stay = stayState(b);
  return (
    <a class="booking-row" href={'#' + b.id}>
      <div>
        <b>{name}</b>
        <div class="muted">
          {S().day(b.checkIn, T.locale)} → {S().day(b.checkOut, T.locale)} ·{' '}
          {plural(nights(b.checkIn, b.checkOut), T.nights)} · {plural(b.guests, T.guests)}
        </div>
        {b.madeAt && <div class="muted small">{String(T.madeOn).replace('{when}', S().when(b.madeAt, T.locale))}</div>}
      </div>
      <div class="row-right">
        <b class="tabular">{S().money(b.total, b.currency, T.locale)}</b>
        <div>
          <BookingPill status={shownStatus(b)} />
          {paid && (
            <>
              {' '}
              <BookingPill status={paid} kind={'pay-' + paid} />
            </>
          )}
          {stay && (
            <>
              {' '}
              <BookingPill status={stay} kind={'stay-' + stay} />
            </>
          )}
        </div>
      </div>
    </a>
  );
}
