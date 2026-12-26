import { useEffect, useState } from 'preact/hooks';

import { BookingRow } from '@web/components/molecules/BookingRow';
import { S, words } from '@web/lib/akoste';
import { B, listingName, localDay, payState, stayState, type MyBooking } from '@web/lib/myBookings';
import { useAlert } from '@web/stores/alert';
import { useMyBookings } from '@web/stores/myBookings';
import { useSession } from '@web/stores/session';

type Section = 'now' | 'pending' | 'past';
type Read =
  | { kind: 'loading' }
  | { kind: 'failed'; text: string }
  | { kind: 'none' }
  | { kind: 'read'; sections: [Section, { b: MyBooking; name: string }[]][] };

/**
 * My bookings (GET /bookings/mine, kept for offline), in three sections: under way and to come, being processed, past and
 * closed (the site's former bookings.js).
 */
export function MyBookingsList({ auth }: { auth: string }) {
  const [read, setRead] = useState<Read>({ kind: 'loading' });
  useEffect(() => {
    const T = words();
    let gone = false;
    void (async () => {
      const r = await B().callKept<MyBooking[]>('/bookings/mine', { auth });
      if (gone) return;
      if (r.status === 401) {
        useSession.getState().signOut(false);
        return void (location.href = '../login/' + S().keep);
      }
      if (r.status !== 200 || !r.data) return setRead({ kind: 'failed', text: T.network });
      useMyBookings.getState().setOffline(r.offline ?? null);
      if (r.offline) useAlert.getState().show('notice', String(T.offlineCopy).replace('{when}', S().when(r.offline, T.locale))); // prettier-ignore
      const today = localDay(0);
      const sectionOf = (b: MyBooking): Section => {
        if (stayState(b) === 'ongoing') return 'now';
        if (b.status === 'requested' && b.checkOut > today) return 'pending';
        if (b.status === 'confirmed' && b.checkIn > today)
          return ['', 'paid', 'declared'].includes(payState(b)) ? 'now' : 'pending';
        return 'past';
      };
      const latestMade = (a: MyBooking, b: MyBooking) =>
        a.madeAt && b.madeAt ? Date.parse(b.madeAt) - Date.parse(a.madeAt) : 0;
      const byStay = (a: MyBooking, b: MyBooking, way: number) =>
        a.checkIn === b.checkIn ? 0 : (a.checkIn < b.checkIn ? -1 : 1) * way;
      const underWay = (b: MyBooking) => (stayState(b) === 'ongoing' ? 0 : 1);
      const sections: Record<Section, MyBooking[]> = { now: [], pending: [], past: [] };
      for (const b of r.data) sections[sectionOf(b)].push(b);
      sections.now.sort((a, b) => underWay(a) - underWay(b) || byStay(a, b, 1) || latestMade(a, b));
      sections.pending.sort((a, b) => byStay(a, b, 1) || latestMade(a, b));
      sections.past.sort((a, b) => byStay(a, b, -1) || latestMade(a, b));
      if (!r.data.length) return setRead({ kind: 'none' });
      const shown: [Section, { b: MyBooking; name: string }[]][] = [];
      for (const key of ['now', 'pending', 'past'] as Section[]) {
        if (!sections[key].length) continue;
        const rows = [];
        for (const b of sections[key]) rows.push({ b, name: await listingName(b.listingId) });
        shown.push([key, rows]);
      }
      if (!gone) setRead({ kind: 'read', sections: shown });
    })().catch(() => {
      if (!gone) setRead({ kind: 'failed', text: navigator.onLine === false ? T.offlineNone : T.network });
    });
    return () => {
      gone = true;
    };
  }, [auth]);
  const T = words();
  return (
    <div id="list-body">
      {read.kind === 'loading' && <p class="muted">{T.loading}</p>}
      {read.kind === 'failed' && <p class="alert error">{read.text}</p>}
      {read.kind === 'none' && (
        <div class="empty">
          <p>{T.none}</p>
          <a class="pill-btn primary" href="../">
            {T.findOne}
          </a>
        </div>
      )}
      {read.kind === 'read' &&
        read.sections.map(([key, rows]) => (
          <section key={key} class="bookings-section" data-section={key}>
            <h2>{T.sections[key]}</h2>
            {rows.map(({ b, name }) => (
              <BookingRow key={b.id} booking={b} name={name} />
            ))}
          </section>
        ))}
    </div>
  );
}
