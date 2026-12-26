import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { MarkupText } from '@web/components/atoms/MarkupText';
import { CardCheck } from '@web/components/molecules/CardCheck';
import { QuoteCountdown, useSecondsLeft } from '@web/components/molecules/QuoteCountdown';
import { StayLedger } from '@web/components/molecules/StayLedger';
import { toLoginBack } from '@web/components/organisms/ListingTrust';
import { reason } from '@web/hooks/useCommand';
import { useSaidCommand } from '@web/hooks/useSaidCommand';
import { S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useListing } from '@web/stores/listing';

export type StayCopy = {
  title: string;
  checkIn: string;
  checkOut: string;
  guests: string;
  children: string;
  code: string;
  submit: string;
};

type Price =
  | { kind: 'none' }
  | { kind: 'loading' }
  | { kind: 'error'; text: string }
  | { kind: 'priced'; price: any; taken: string[] };

const plural = (n: number, word: string) => `${n} ${n > 1 ? word : word.replace(/s$/, '')}`;

/**
 * The stay card of a listing (the site's former listing.js): the stay asked, its price for anyone (GET /listings/{id}/price) with the nights
 * that are not free, then, signed in, the quote (POST /quotes, read at GET /quotes/{id}) and the booking made from it
 * (POST /bookings), which lands on the booking's page. A listing of a demo host is priced and never quoted.
 */
export function ListingStay({ id, copy, source }: { id: string; copy: StayCopy; source: string }) {
  const T = words();
  const { listing, eventLabels, formHidden } = useListing();
  const form = useRef<HTMLFormElement>(null);
  const [price, setPrice] = useState<Price>({ kind: 'none' });
  const [quote, setQuote] = useState<any>(null);
  // A stay priced again hides the quote asked before, as the site did; it stays drawn, hidden.
  const [quoteShown, setQuoteShown] = useState(false);
  const command = useSaidCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const left = useSecondsLeft(quote ? quote.validUntil : null);
  const money = (c: number, cur: string) => S().money(c, cur, T.locale);
  const fields = () => (form.current as HTMLFormElement).elements as any;

  // The stay asked for on the home page comes in the query string.
  useLayoutEffect(() => {
    if ((!S().api && !S().demo) || !id) return;
    const F = fields();
    for (const k of ['checkIn', 'checkOut', 'guests', 'children', 'code'])
      if (S().params.get(k)) F[k].value = S().params.get(k);
    const today = new Date().toISOString().slice(0, 10);
    F.checkIn.min = today;
    F.checkOut.min = today;
  }, []);

  const venue = listing && listing.eventVenue;
  useEffect(() => {
    if (!listing) return;
    if (venue) fields().guests.max = String(venue.attendees);
    const F = fields();
    if (F.checkIn.value && F.checkOut.value) void priceIt();
  }, [listing]);

  const stayQuery = () => {
    const F = fields();
    const q = new URLSearchParams({
      checkIn: F.checkIn.value,
      checkOut: F.checkOut.value,
      guests: F.guests.value || '1',
    });
    if (F.children.value) q.set('children', F.children.value);
    if (F.sleepers && F.sleepers.value) q.set('sleepers', F.sleepers.value);
    if (F.code.value.trim()) q.set('code', F.code.value.trim());
    return q;
  };

  async function priceIt() {
    hide();
    setQuoteShown(false);
    setPrice({ kind: 'loading' });
    const F = fields();
    const nights = await S().call<any[]>(
      '/listings/' + encodeURIComponent(id) + '/calendar?from=' + F.checkIn.value + '&to=' + F.checkOut.value,
    );
    const taken =
      nights.status === 200 && Array.isArray(nights.data) ? nights.data.filter(n => !n.available).map(n => n.date) : [];
    const r = await S().call<any>('/listings/' + encodeURIComponent(id) + '/price?' + stayQuery());
    if (r.status !== 200) {
      return setPrice({
        kind: 'error',
        text:
          r.status === 400 && r.data && r.data.error
            ? reason(r.data.error)
            : r.status === 400
              ? String((r.data && r.data.message) ?? '')
              : T.network,
      });
    }
    setPrice({ kind: 'priced', price: r.data, taken });
  }

  async function askQuote() {
    hide();
    if (S().demo) return show('notice', <MarkupText text={T.demoQuote} />);
    const auth = S().token.get();
    if (!auth) return toLoginBack();
    const F = fields();
    const body: Record<string, unknown> = {
      listingId: id,
      checkIn: F.checkIn.value,
      checkOut: F.checkOut.value,
      guests: Number(F.guests.value || 1),
    };
    if (F.children.value) body.children = Number(F.children.value);
    if (F.sleepers && F.sleepers.value) body.sleepers = Number(F.sleepers.value);
    if (F.code.value.trim()) body.code = F.code.value.trim();
    const made = await command('/quotes', { body, auth });
    if (!made) return;
    const r = await S().call<any>('/quotes/' + encodeURIComponent((made.result as any).id), { auth });
    if (r.status !== 200) return show('error', T.network);
    setQuote(r.data);
    setQuoteShown(true);
  }

  const quoteBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (quote && quoteShown) quoteBox.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [quote, quoteShown]);

  async function book() {
    hide();
    const auth = S().token.get();
    const body: Record<string, unknown> = { quoteId: quote.id, source };
    const intro = document.getElementById('introduction') as HTMLTextAreaElement | null;
    if (intro) body.introduction = intro.value;
    const event = document.getElementById('event-type') as HTMLSelectElement | null;
    if (event) body.eventType = event.value;
    const booked = await command('/bookings', { body, auth });
    if (!booked) return;
    show('ok', T.booked);
    location.href = '../bookings/' + S().keep + '#' + (booked.result as any).id;
  }

  const auth = S().token.get();
  const rules = quote && quote.houseRules;
  return (
    <aside class="auth-card stay-card">
      <h2>{copy.title}</h2>
      <form
        id="stay"
        novalidate
        ref={form}
        hidden={formHidden}
        onSubmit={event => {
          event.preventDefault();
          const F = fields();
          if (!F.checkIn.value || !F.checkOut.value) return show('error', T.needDates);
          if (F.checkOut.value <= F.checkIn.value) return show('error', T.badDates);
          const override = S().override;
          // The address keeps what it heard (`api`, `source`): the site wrote it so, the stay's own fields left out of it.
          history.replaceState(
            null,
            '',
            '?' +
              new URLSearchParams(
                [...S().params.entries()].filter(([k]) => (k === 'api' && override) || k === 'source'),
              ).toString() +
              '#' +
              id,
          );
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
            <label for="children">{copy.children}</label>
            <input id="children" name="children" type="number" min="0" />
          </div>
        </div>
        {venue && venue.sleeps > 0 ? (
          <div class="field">
            <label for="sleepers">{T.venue.sleepers.replace('{n}', venue.sleeps)}</label>
            <input id="sleepers" name="sleepers" type="number" min="0" max={venue.sleeps} defaultValue="0" />
          </div>
        ) : null}
        <div class="field">
          <label for="code">{copy.code}</label>
          <input id="code" name="code" type="text" autocomplete="off" />
        </div>
        <button class="submit" type="submit">
          {copy.submit}
        </button>
      </form>
      <div id="price" style="margin-top:16px">
        {price.kind === 'loading' ? <p class="muted">{T.loading}</p> : null}
        {price.kind === 'error' ? (
          <p class="alert error">
            <MarkupText text={price.text} />
          </p>
        ) : null}
        {price.kind === 'priced' ? (
          <>
            <h3>{T.priceTitle.replace('{nights}', plural(price.price.nights, T.nights))}</h3>
            <StayLedger price={price.price} currency={price.price.currency} />
            <p class="muted small">{`${T.priceNote} ${T.policy[price.price.cancellationPolicy] || ''}`}</p>
            {price.taken.length ? (
              <p class="alert notice">
                {T.nightsTaken.replace('{dates}', price.taken.map(d => S().day(d, T.locale)).join(', '))}
              </p>
            ) : null}
            {listing && listing.example ? (
              <p class="alert notice">{T.exampleListing}</p>
            ) : (
              <>
                <div class="actions">
                  <BusyButton
                    class="pill-btn primary"
                    id="ask-quote"
                    disabled={price.taken.length > 0}
                    hidden={quoteShown}
                    work={askQuote}
                  >
                    {T.askQuote}
                  </BusyButton>
                </div>
                <p class="muted small">{T.quoteNote}</p>
              </>
            )}
          </>
        ) : null}
      </div>
      <div id="quote" style="margin-top:16px" hidden={!quoteShown} ref={quoteBox}>
        {quote ? (
          <>
            <h3>{T.quoteTitle}</h3>
            <StayLedger price={quote} currency={quote.currency} />
            <p class="muted small">
              {`${T.quoteValid.replace('{when}', S().when(quote.validUntil, T.locale))} ${T.policy[quote.cancellationPolicy] || ''}${
                rules
                  ? ' · ' + T.rules.times.replace('{in}', rules.checkInFrom).replace('{out}', rules.checkOutBefore)
                  : ''
              }`}
            </p>
            <QuoteCountdown left={left} />
            {listing && listing.free ? (
              <>
                <div class="field">
                  <label for="introduction">{T.introduction}</label>
                  <textarea id="introduction" maxLength={2000} rows={4} required />
                  <p class="muted small">{T.introductionNote}</p>
                </div>
                {listing.freeCardRequired && auth ? <CardCheck auth={auth} why={T.card.why} /> : null}
              </>
            ) : null}
            {venue ? (
              <>
                <div class="field">
                  <label for="event-type">{T.venue.eventType}</label>
                  <select id="event-type" required>
                    {venue.eventTypes.map((t: string) => (
                      <option value={t}>{eventLabels.get(t) || t}</option>
                    ))}
                  </select>
                </div>
                <div class="field">
                  <label for="introduction">{T.venue.message}</label>
                  <textarea id="introduction" maxLength={2000} rows={4} required />
                  <p class="muted small">{T.venue.messageNote}</p>
                </div>
                {venue.deposit > 0 ? (
                  <>
                    <p class="muted small">
                      {T.venue.depositNote.replace('{amount}', money(venue.deposit, listing.currency))}
                    </p>
                    {auth ? <CardCheck auth={auth} why={T.venue.cardWhy} /> : null}
                  </>
                ) : null}
              </>
            ) : null}
            <div class="actions">
              <BusyButton class="pill-btn primary" id="book" disabled={!left} work={book}>
                {listing && listing.bookingMode === 'request' ? T.request : T.book}
              </BusyButton>
            </div>
            <p class="muted small">
              {listing && listing.free
                ? T.freeRequestNote
                : listing && listing.bookingMode === 'request'
                  ? T.requestNote
                  : T.bookNote}
            </p>
          </>
        ) : null}
      </div>
    </aside>
  );
}
