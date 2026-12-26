import { Fragment } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { MarkupText } from '@web/components/atoms/MarkupText';
import { QuoteCountdown, useSecondsLeft } from '@web/components/molecules/QuoteCountdown';
import { StayLedger } from '@web/components/molecules/StayLedger';
import { toLoginBack } from '@web/components/organisms/ListingTrust';
import { reason, useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

export type RoomStayCopy = {
  title: string;
  checkIn: string;
  checkOut: string;
  guests: string;
  rooms: string;
  submit: string;
};

// The rooms of a stay are held together, ten at most, and count as one of the traveller's stays (group holds).
const MAX_ROOMS = 10;
const plural = (n: number, word: string) => `${n} ${n > 1 ? word : word.replace(/s$/, '')}`;

type Price =
  | { kind: 'none' }
  | { kind: 'loading' }
  | { kind: 'notice'; text: string }
  | { kind: 'error'; text: string }
  | { kind: 'priced'; price: any; rooms: number };

type Stay = { allotmentId: string; holds: { unitId: string; holdId: string }[]; quotes: any[] };

type Props = {
  copy: RoomStayCopy;
  /** The type read, null while it is not (nothing is priced before). */
  type: any | null;
  typeId: string;
  hidden: boolean;
  /** Whether there is a type to ask a stay of (an API, and the type named): the stay asked is read from the address then. */
  ready: boolean;
  onFree(free: number, total: number): void;
};

/**
 * The stay card of a room type (the site's former room.js): the price of one room for anyone (a free unit's), times the rooms; then, signed in,
 * the rooms allotted, held together and quoted, all or none — a refusal releases the holds taken — and booked one by one.
 */
export function RoomStay({ copy, type, typeId, hidden, ready, onFree }: Props) {
  const T = words();
  const form = useRef<HTMLFormElement>(null);
  const [price, setPrice] = useState<Price>({ kind: 'none' });
  const [stay, setStay] = useState<Stay | null>(null);
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const validUntil = stay ? stay.quotes.map(q => q.validUntil).sort()[0] : null;
  const left = useSecondsLeft(validUntil);
  const fields = () => (form.current as HTMLFormElement).elements as any;
  const rooms = () => Math.max(1, Math.min(MAX_ROOMS, Number(fields().rooms.value || 1)));
  const guestsPerRoom = () => Math.ceil(Number(fields().guests.value || 1) / rooms());

  useLayoutEffect(() => {
    if (!ready) return;
    const F = fields();
    for (const k of ['checkIn', 'checkOut', 'guests', 'rooms']) if (S().params.get(k)) F[k].value = S().params.get(k);
    F.rooms.max = MAX_ROOMS;
    const today = new Date().toISOString().slice(0, 10);
    F.checkIn.min = today;
    F.checkOut.min = today;
  }, []);

  useEffect(() => {
    if (!type) return;
    const F = fields();
    if (F.checkIn.value && F.checkOut.value) void priceIt();
  }, [type]);

  /** A refusal said as the site says it, in the alert box; what was booked before it said after it. */
  const said = async (path: string, options: Parameters<typeof command>[1], after = '') => {
    const outcome = await command(path, { ...options, quiet: true });
    if (!outcome) return null;
    if (outcome.status === 'SUCCESS') return outcome;
    show(
      outcome.status === 'PENDING' ? 'notice' : 'error',
      <>
        <MarkupText text={outcome.message ?? ''} />
        {after}
      </>,
    );
    return null;
  };

  async function priceIt() {
    // On the examples, the notice that this is one stays.
    if (!S().demo) hide();
    setStay(null);
    const units: string[] = (type && type.unitIds) || [];
    if (!units.length) return setPrice({ kind: 'notice', text: T.noUnits });
    if (guestsPerRoom() > type.capacity)
      return setPrice({ kind: 'error', text: T.tooManyPerRoom.replace('{n}', type.capacity) });
    setPrice({ kind: 'loading' });
    const F = fields();
    const q = new URLSearchParams({
      checkIn: F.checkIn.value,
      checkOut: F.checkOut.value,
      guests: String(guestsPerRoom()),
    });
    // The price of a room is a free unit's: the units free on every night asked for, read on their own calendars.
    const calendars = await Promise.all(
      units.map(u =>
        S().call<any[]>(
          '/listings/' + encodeURIComponent(u) + '/calendar?from=' + F.checkIn.value + '&to=' + F.checkOut.value,
        ),
      ),
    );
    const free = units.filter(
      (_, i) =>
        calendars[i].status === 200 &&
        Array.isArray(calendars[i].data) &&
        (calendars[i].data as any[]).every(n => n.available),
    );
    // How many of the type's rooms are free on every night asked for, out of all of them.
    onFree(free.length, units.length);
    if (free.length < rooms())
      return setPrice({
        kind: 'error',
        text: free.length ? T.onlyFree.replace('{n}', free.length) : reason('NotEnoughFreeUnits'),
      });
    const r = await S().call<any>('/listings/' + encodeURIComponent(free[0]) + '/price?' + q);
    if (r.status !== 200)
      return setPrice({
        kind: 'error',
        text: r.status === 400 && r.data && r.data.error ? reason(r.data.error) : T.network,
      });
    setPrice({ kind: 'priced', price: r.data, rooms: rooms() });
  }

  // Releasing one hold of a group releases every room of it.
  async function release(holds: Stay['holds'], auth: string) {
    if (holds.length)
      await S().call('/holds/' + encodeURIComponent(holds[0].holdId) + '/release', { method: 'POST', auth });
  }

  async function holdRooms() {
    hide();
    if (S().demo) return show('notice', <MarkupText text={T.demoQuote} />);
    const auth = S().token.get();
    if (!auth) return toLoginBack();
    const F = fields();
    const stayBody = { checkIn: F.checkIn.value, checkOut: F.checkOut.value, guests: guestsPerRoom() };
    const allotted = await said('/room-types/' + encodeURIComponent(typeId) + '/allotments', {
      body: { rooms: rooms(), from: stayBody.checkIn, to: stayBody.checkOut, guests: Number(F.guests.value || 1) },
      auth,
    });
    if (!allotted) return;
    const unitIds: string[] = (allotted.result as any).unitIds;
    // Every room held in one decision, all or none, as one of the traveller's stays.
    const held = await said('/holds/together', {
      body: {
        checkIn: stayBody.checkIn,
        checkOut: stayBody.checkOut,
        stays: unitIds.map(listingId => ({ listingId, guests: stayBody.guests })),
      },
      auth,
    });
    if (!held) return;
    const holds = unitIds.map((unitId, i) => ({ unitId, holdId: (held.result as any).holdIds[i] }));
    const quotes: any[] = [];
    for (const h of holds) {
      const made = await said('/quotes', { body: { listingId: h.unitId, ...stayBody }, auth });
      if (!made) return release(holds, auth);
      const r = await S().call<any>('/quotes/' + encodeURIComponent((made.result as any).id), { auth });
      if (r.status !== 200) return (show('error', T.network), release(holds, auth));
      quotes.push(r.data);
    }
    setStay({ allotmentId: (allotted.result as any).id, holds, quotes });
  }

  const quoteBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (stay) quoteBox.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [stay]);

  async function bookAll() {
    hide();
    if (!stay) return;
    const auth = S().token.get();
    const booked: string[] = [];
    for (const q of stay.quotes) {
      // The rooms booked so far stay booked: the traveller sees them on their bookings and decides.
      const made = await said(
        '/bookings',
        { body: { quoteId: q.id }, auth },
        booked.length ? ' ' + T.partlyBooked.replace('{n}', booked.length) : '',
      );
      if (!made) return;
      booked.push((made.result as any).id);
    }
    show('ok', T.booked);
    location.href = '../bookings/' + S().keep + '#' + booked[0];
  }

  const money = (c: number, cur: string) => S().money(c, cur, T.locale);
  const cur = stay ? stay.quotes[0].currency : '';
  const total = stay ? stay.quotes.reduce((s, q) => s + q.total, 0) : 0;
  return (
    <aside class="auth-card stay-card">
      <h2>{copy.title}</h2>
      <form
        id="stay"
        novalidate
        ref={form}
        hidden={hidden}
        onSubmit={event => {
          event.preventDefault();
          const F = fields();
          if (!F.checkIn.value || !F.checkOut.value) return show('error', T.needDates);
          if (F.checkOut.value <= F.checkIn.value) return show('error', T.badDates);
          if (Number(F.rooms.value) > MAX_ROOMS) F.rooms.value = MAX_ROOMS;
          const override = S().override as string | undefined;
          const q = new URLSearchParams(override ? { api: override } : {});
          for (const k of ['checkIn', 'checkOut', 'guests', 'rooms']) q.set(k, F[k].value);
          history.replaceState(null, '', '?' + q + location.hash);
          void priceIt();
        }}
      >
        <div class="two">
          <div class="field">
            <label for="checkIn">{copy.checkIn}</label>
            <input id="checkIn" name="checkIn" type="date" required />
          </div>
          <div class="field">
            <label for="checkOut">{copy.checkOut}</label>
            <input id="checkOut" name="checkOut" type="date" required />
          </div>
        </div>
        <div class="two">
          <div class="field">
            <label for="guests">{copy.guests}</label>
            <input id="guests" name="guests" type="number" min="1" defaultValue="2" required />
          </div>
          <div class="field">
            <label for="rooms">{copy.rooms}</label>
            <input id="rooms" name="rooms" type="number" min="1" max="10" defaultValue="1" required />
          </div>
        </div>
        <button class="submit" type="submit">
          {copy.submit}
        </button>
      </form>
      <div id="price" style="margin-top:16px">
        {price.kind === 'loading' ? <p class="muted">{T.loading}</p> : null}
        {price.kind === 'notice' ? <p class="alert notice">{price.text}</p> : null}
        {price.kind === 'error' ? (
          <p class="alert error">
            <MarkupText text={price.text} />
          </p>
        ) : null}
        {price.kind === 'priced' ? (
          <>
            <h3>{T.priceTitle.replace('{nights}', plural(price.price.nights, T.nights))}</h3>
            <StayLedger price={price.price} currency={price.price.currency} />
            {price.rooms > 1 ? (
              <p class="total-rooms">
                <b>
                  {T.timesRooms
                    .replace('{n}', price.rooms)
                    .replace('{total}', money(price.price.total * price.rooms, price.price.currency))}
                </b>
              </p>
            ) : null}
            <p class="muted small">{T.priceNote}</p>
            <div class="actions">
              <BusyButton class="pill-btn primary" id="hold" hidden={Boolean(stay)} work={holdRooms}>
                {price.rooms > 1 ? T.holdRooms.replace('{n}', price.rooms) : T.holdRoom}
              </BusyButton>
            </div>
            <p class="muted small">{T.holdNote}</p>
          </>
        ) : null}
      </div>
      <div id="quote" style="margin-top:16px" hidden={!stay} ref={quoteBox}>
        {stay ? (
          <>
            <h3>{stay.quotes.length > 1 ? T.quotesTitle.replace('{n}', stay.quotes.length) : T.quoteTitle}</h3>
            {stay.quotes.map((q, i) => (
              <Fragment key={q.id}>
                {stay.quotes.length > 1 ? <p class="muted small">{T.roomN.replace('{n}', i + 1)}</p> : null}
                <StayLedger price={q} currency={cur} />
              </Fragment>
            ))}
            {stay.quotes.length > 1 ? (
              <p class="total-rooms">
                <b>{T.allRooms.replace('{total}', money(total, cur))}</b>
              </p>
            ) : null}
            <p class="muted small">{T.quoteValid.replace('{when}', S().when(validUntil as string, T.locale))}</p>
            <QuoteCountdown left={left} />
            <div class="actions">
              <BusyButton class="pill-btn primary" id="book" disabled={!left} work={bookAll}>
                {stay.quotes.length > 1 ? T.bookRooms.replace('{n}', stay.quotes.length) : T.book}
              </BusyButton>
              <BusyButton
                class="pill-btn"
                id="let-go"
                work={async () => {
                  const auth = S().token.get() as string;
                  await release(stay.holds, auth);
                  setStay(null);
                  show('ok', T.released);
                  await priceIt();
                }}
              >
                {T.letGo}
              </BusyButton>
            </div>
            <p class="muted small">{T.bookNote}</p>
          </>
        ) : null}
      </div>
    </aside>
  );
}
