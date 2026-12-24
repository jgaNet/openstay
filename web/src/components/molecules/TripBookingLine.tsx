import { words } from '@web/lib/akoste';
import type { Stage } from '@web/lib/trip';

/** Where a stage sleeps: its Akoste booking, linked, or cancelled; the nights booked elsewhere; or nothing booked yet. */
export function TripBookingLine({ stage }: { stage: Stage }) {
  const T = words();
  const b = stage.booking;
  const away = stage.bookedElsewhere;
  if (away && (!b || b.cancelled)) {
    const more = [away.address, away.reference].filter(Boolean).join(' · ');
    return (
      <>
        <span class="pill ok" data-elsewhere>
          {away.name ? T.bookedElsewhereAt.replace('{name}', away.name) : T.bookedElsewhere}
        </span>
        {more && (
          <>
            {' '}
            <span class="muted">{more}</span>
          </>
        )}
      </>
    );
  }
  if (!b) return <span class="muted">{T.noBooking}</span>;
  if (b.cancelled) return <span class="pill warn">{T.bookingCancelled}</span>;
  return (
    <a href={`../bookings/#${b.id}`} data-nav-keep>
      {T.booked.replace('{title}', b.listingTitle || T.aPlace)}
    </a>
  );
}
