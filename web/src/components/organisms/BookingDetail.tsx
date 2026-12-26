import { useEffect, useState } from 'preact/hooks';

import { BookingPill } from '@web/components/molecules/BookingRow';
import { ArrivalCard } from '@web/components/organisms/ArrivalCard';
import { BookingPayment } from '@web/components/organisms/BookingPayment';
import { InvoiceRequestCard } from '@web/components/organisms/InvoiceRequestCard';
import { ProtectionsCard } from '@web/components/organisms/ProtectionsCard';
import { ReceiptsCard } from '@web/components/organisms/ReceiptsCard';
import { TravellerDepositCard } from '@web/components/organisms/TravellerDepositCard';
import { S, words } from '@web/lib/akoste';
import { B, listingName, nights, plural, reviewable, shownStatus, type MyBooking } from '@web/lib/myBookings';
import { eventSaid } from '@web/lib/stayDeposit';
import { useAlert } from '@web/stores/alert';
import { useMyBookings } from '@web/stores/myBookings';
import { useSession } from '@web/stores/session';

type Read =
  | { kind: 'loading' }
  | { kind: 'failed'; text: string }
  | { kind: 'read'; b: MyBooking; name: string; offline: boolean };

/**
 * One of my bookings, at `#<id>` (GET /bookings/{id}, kept for offline; the site's former bookings.js): its stay, its price line by line, its
 * payment, its deposit, its arrival, its receipts, its invoice and my protections. Offline, what acts waits for the network.
 */
export function BookingDetail({ id, auth }: { id: string; auth: string }) {
  const [read, setRead] = useState<Read>({ kind: 'loading' });
  useEffect(() => {
    const T = words();
    let gone = false;
    void (async () => {
      const r = await B().callKept<MyBooking>('/bookings/' + encodeURIComponent(id), { auth });
      if (gone) return;
      if (r.status === 401) {
        useSession.getState().signOut(false);
        return void (location.href = '../login/' + S().keep);
      }
      if (r.status === 404) return setRead({ kind: 'failed', text: T.notFound });
      if (r.status !== 200 || !r.data) return setRead({ kind: 'failed', text: T.network });
      useMyBookings.getState().setOffline(r.offline ?? null);
      if (r.offline) useAlert.getState().show('notice', String(T.offlineCopy).replace('{when}', S().when(r.offline, T.locale))); // prettier-ignore
      const name = await listingName(r.data.listingId);
      if (!gone) setRead({ kind: 'read', b: r.data, name, offline: Boolean(r.offline) });
    })().catch(() => {
      if (!gone) setRead({ kind: 'failed', text: navigator.onLine === false ? T.offlineNone : T.network });
    });
    return () => {
      gone = true;
    };
  }, [id, auth]);
  const T = words();
  if (read.kind === 'loading')
    return (
      <div id="one-body">
        <p class="muted">{T.loading}</p>
      </div>
    );
  if (read.kind === 'failed')
    return (
      <div id="one-body">
        <p class="alert error">{read.text}</p>
      </div>
    );
  const { b, name, offline } = read;
  const p = b.payment;
  const keep = S().keep;
  const day = (iso: string) => S().day(iso, T.locale);
  const money = (c: number) => S().money(c, b.currency, T.locale);
  const settled = (p && (p.status === 'paid' || p.status === 'declared')) || false;
  return (
    <div id="one-body">
      <div class="one-head">
        <div>
          <h2>{name}</h2>
          <p class="muted">
            {day(b.checkIn)} → {day(b.checkOut)} · {plural(nights(b.checkIn, b.checkOut), T.nights)} ·{' '}
            {plural(b.guests, T.guests)}
            {b.children ? ` (${b.children} ${T.children})` : ''}
          </p>
        </div>
        <div>
          <BookingPill status={shownStatus(b)} />
          {p && b.status === 'confirmed' && (
            <>
              {' '}
              <BookingPill status={p.status} kind={'pay-' + p.status} />
            </>
          )}
        </div>
      </div>
      <div class="actions">
        {reviewable(b) && (
          <a class="pill-btn primary" href={`../review/${keep}#${encodeURIComponent(b.id)}`} data-review>
            {T.reviewStay}
          </a>
        )}
        <a class="pill-btn" href={`../listing/${keep}#${encodeURIComponent(b.listingId)}`}>
          {T.seeListing}
        </a>
        <a class="pill-btn" href={`../listing-history/${keep}#${encodeURIComponent(b.listingId)}`} data-history>
          {T.listingHistory}
        </a>
        <a
          class="pill-btn"
          href={`../messages/?listing=${encodeURIComponent(b.listingId)}&booking=${encodeURIComponent(b.id)}${keep ? '&' + keep.slice(1) : ''}`}
        >
          {T.writeHost}
        </a>
      </div>
      <section class="auth-card">
        <h3>{T.total}</h3>
        <table class="ledger-table tabular">
          <tbody>
            {(b.lines || []).map((l, i) => (
              <tr key={i} class={l.for === 'platform' ? 'zero' : ''}>
                <td>
                  {B().lineLabel(l.label, T.locale)}
                  {l.for === 'external' && (
                    <>
                      {' '}
                      <span class="muted small">{T.external}</span>
                    </>
                  )}
                </td>
                <td>{money(l.amount)}</td>
              </tr>
            ))}
            <tr class="total">
              <td>{T.totalLine}</td>
              <td>{money(b.total)}</td>
            </tr>
          </tbody>
        </table>
        <p class="muted small">
          {(T.policies && b.cancellationPolicy && T.policies[b.cancellationPolicy]) ||
            `${T.policy}: ${b.cancellationPolicy}`}
        </p>
      </section>
      {b.introduction && (
        <section class="auth-card">
          <h3>{T.introduction}</h3>
          <p>{b.introduction}</p>
        </section>
      )}
      {b.event && (
        <section class="auth-card">
          <h3>{T.event.title}</h3>
          <p>{eventSaid(b.event)}</p>
        </section>
      )}
      {!offline && b.event && (b.event.deposit ?? 0) > 0 && b.status === 'confirmed' ? (
        <TravellerDepositCard bookingId={b.id} auth={auth} />
      ) : (
        <section class="auth-card" id="deposit" hidden />
      )}
      <BookingPayment booking={b} auth={auth} offline={offline} />
      {b.status === 'confirmed' && (settled || b.total === 0) ? (
        <ArrivalCard bookingId={id} auth={auth} />
      ) : (
        <section class="auth-card" id="arrival" hidden />
      )}
      {offline ? (
        <section class="auth-card" id="receipts" hidden>
          <h3>{T.receipts}</h3>
          <ul id="receipts-list" />
        </section>
      ) : (
        <ReceiptsCard bookingId={id} currency={b.currency} auth={auth} />
      )}
      {/* A paid stay has an invoice, the host's, asked for here and read on its own printable page (ADR 149). */}
      {!offline && settled && b.total > 0 ? (
        <InvoiceRequestCard bookingId={id} auth={auth} />
      ) : (
        <section class="auth-card" id="invoice" hidden />
      )}
      <ProtectionsCard booking={b} auth={auth} />
    </div>
  );
}
