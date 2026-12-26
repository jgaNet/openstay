import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

import { S, words } from '@web/lib/akoste';
import { useHostBookings, type HostEntry } from '@web/stores/hostBookings';

const asDay = (iso: string) => new Date(iso + 'T00:00:00Z');
type RangeFormat = Intl.DateTimeFormat & { formatRange?: (a: Date, b: Date) => string };
const range = (format: RangeFormat, from: string, to: string) =>
  typeof format.formatRange === 'function'
    ? format.formatRange(asDay(from), asDay(to))
    : `${format.format(asDay(from))} – ${format.format(asDay(to))}`;

/** The reader's own day, as an ISO date, `offset` days from today. */
const localDay = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const nightsOf = (e: HostEntry) =>
  typeof e.nights === 'number' ? e.nights : Math.round((Date.parse(e.checkOut) - Date.parse(e.checkIn)) / 86400000);

/** A row's cells, as the site wrote them: the parts of a cell joined by « · ». */
const joined = (parts: ComponentChildren[]) =>
  parts.map((part, i) => (
    <>
      {i > 0 && ' · '}
      {part}
    </>
  ));

/**
 * The bookings a host received in the range asked (the site's former host-bookings.js): the summary, a legend of the origins, and one row per
 * booking here or stay elsewhere, the one the address names (`#<id>`) marked and brought into view.
 */
export function HostBookingsTable() {
  const { body, titles, origin: wanted, range: asked } = useHostBookings();
  const box = useRef<HTMLDivElement>(null);
  const T = words();
  const keep = S().keep;
  const named = decodeURIComponent(location.hash.replace(/^#/, ''));
  const shown =
    body.kind === 'read'
      ? body.entries.filter(e => wanted === 'all' || (wanted === 'elsewhere') === Boolean(e.elsewhere))
      : [];
  useEffect(() => {
    const row = named && box.current?.querySelector('tr.named');
    if (row) row.scrollIntoView({ block: 'center' });
  });
  if (body.kind === 'loading') return <div id="list-body"><p class="muted">{T.loading}</p></div>; // prettier-ignore
  if (body.kind === 'failed') return <div id="list-body"><p class="alert error">{T.network}</p></div>; // prettier-ignore
  if (body.kind === 'notAHost')
    return (
      <div id="list-body">
        <div class="empty">
          <p>{T.notAHost}</p>
          <a class="pill-btn primary" href="../signup/?role=host">
            {T.becomeHost}
          </a>
        </div>
      </div>
    );
  if (body.kind === 'empty') return <div id="list-body" />;
  if (!shown.length)
    return (
      <div id="list-body">
        <div class="empty">
          <p>{T.none}</p>
        </div>
      </div>
    );

  const fr = T.locale.startsWith('fr');
  const short = new Intl.DateTimeFormat(
    T.locale,
    fr
      ? { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }
      : { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' },
  );
  const long = new Intl.DateTimeFormat(T.locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const money = (cents: number, currency: string) => S().money(cents, currency, T.locale);
  const originOf = (e: HostEntry) =>
    e.elsewhere ? (e.channel ? T.channels[e.channel] || e.channel : T.elsewhere) : T.akoste;
  // A stay booked here that costs something and is not paid yet is booked, not confirmed (ADR 165). A free stay is confirmed.
  const awaiting = (e: HostEntry) => !e.elsewhere && e.status === 'confirmed' && (e.total ?? 0) > 0 && !e.paidAt;
  const status = (e: HostEntry) =>
    (e.elsewhere ? T.elsewhereStatus[e.status] : T.status[awaiting(e) ? 'awaitingPayment' : e.status]) || e.status;
  const guestsOf = (e: HostEntry) => (e.guests ? String(T.guests).replace('{n}', String(e.guests)) : '');
  const guest = (e: HostEntry) => {
    if (!e.elsewhere) {
      // A booking made on Akoste: its traveller's passport, as the host reads it.
      const passport = e.travellerId ? (
        <a href={`../passport/${keep}#${encodeURIComponent(e.travellerId)}`}>{T.passport}</a>
      ) : (
        ''
      );
      return joined([guestsOf(e), passport].filter(Boolean));
    }
    const name = e.guestErased ? T.erased : e.guestName || '';
    return joined([name, guestsOf(e)].filter(Boolean));
  };
  const amount = (e: HostEntry) =>
    e.elsewhere
      ? typeof e.amount === 'number' && e.currency
        ? money(e.amount, e.currency)
        : '—'
      : money(e.total ?? 0, e.currency ?? 'EUR');
  // A stay booked here is reviewed from its check-out day up to 14 days after it (the API decides).
  const reviewable = (e: HostEntry) =>
    !e.elsewhere && e.status === 'confirmed' && e.checkOut <= localDay(0) && e.checkOut >= localDay(-14);
  const action = (e: HostEntry) => {
    if (!e.elsewhere && e.status === 'requested')
      return (
        <a class="pill-btn primary" href={`../request/${keep}#${encodeURIComponent(e.id)}`}>
          {T.answer}
        </a>
      );
    if (reviewable(e))
      return (
        <a class="pill-btn" href={`../review/${keep}#${encodeURIComponent(e.id)}`} data-review>
          {T.reviewGuest}
        </a>
      );
    return null;
  };
  const here = shown.filter(e => !e.elsewhere).length;
  const away = shown.length - here;
  const nights = shown.reduce((sum, e) => sum + nightsOf(e), 0);
  const summary = String(T.summary)
    .replace('{here}', String(here))
    .replace('{away}', String(away))
    .replace('{nights}', String(nights));
  const { from, to } = asked();
  const period = String(T.period).replace('{range}', range(long, from, to));
  const C = T.columns;
  return (
    <div id="list-body" ref={box}>
      <p class="muted" id="summary">
        <strong id="period">{period}</strong>
        <br />
        {summary}
      </p>
      <p class="origin-legend">
        <span>
          <span class="origin-badge">{T.akoste}</span> {T.legend.here}
        </span>
        <span>
          <span class="origin-badge away">{T.elsewhere}</span> {T.legend.away}
        </span>
      </p>
      <div class="table-scroll">
        <table class="ledger-table host-bookings">
          <caption class="sr-only">{T.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{C.dates}</th>
              <th scope="col">{C.listing}</th>
              <th scope="col">{C.origin}</th>
              <th scope="col">{C.guest}</th>
              <th scope="col">{C.status}</th>
              <th scope="col">{C.amount}</th>
              <th scope="col">
                <span class="sr-only">{C.action}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map(e => (
              <tr
                key={e.id}
                data-id={e.id}
                class={`${e.elsewhere ? 'elsewhere' : 'here'}${e.id === named ? ' named' : ''}`}
                aria-current={e.id === named ? 'true' : undefined}
              >
                <td data-label={C.dates}>
                  <span class="stay-dates">{range(short, e.checkIn, e.checkOut)}</span>
                  <br />
                  <span class="muted small">{String(T.nights).replace('{n}', String(nightsOf(e)))}</span>
                </td>
                <td data-label={C.listing}>
                  <a href={`../listing/${keep}#${encodeURIComponent(e.listingId)}`}>
                    {(titles && titles.get(e.listingId)) || T.aListing}
                  </a>
                </td>
                <td class="origin">
                  <span class={`origin-badge${e.elsewhere ? ' away' : ''}`}>{originOf(e)}</span>
                </td>
                <td data-label={C.guest}>{guest(e)}</td>
                <td data-label={C.status}>{status(e)}</td>
                <td data-label={C.amount}>{amount(e)}</td>
                <td class="action">{action(e)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
