import { useEffect, useState } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { BusyButton } from '@web/components/molecules/BusyButton';
import { HostDepositCard } from '@web/components/organisms/HostDepositCard';
import { useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import { eventSaid } from '@web/lib/stayDeposit';
import { useAlert } from '@web/stores/alert';
import { useSession } from '@web/stores/session';

type Booking = {
  id: string;
  listingId: string;
  travellerId: string;
  status: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  children?: number;
  total: number;
  currency: string;
  expiresAt?: string;
  introduction?: string;
  event?: { type: string; attendees: number; sleepers: number; deposit?: number };
};
type Listing = { title: string; city: string };
type Read =
  | { kind: 'none' }
  | { kind: 'loading' }
  | { kind: 'failed'; text: string }
  | { kind: 'read'; b: Booking; traveller: boolean; listing: Listing | null };

const here = () => location.pathname + location.search + location.hash;
const toLogin = () => {
  const keep = S().keep;
  location.href = '../login/' + (keep ? keep + '&' : '?') + 'next=' + encodeURIComponent(here());
};

/** A request waiting for its host is answered here; any other state is told as it is. */
function Decision({ b, auth, reload }: { b: Booking; auth: string; reload: () => void }) {
  const T = words();
  const { show, hide } = useAlert();
  const command = useCommand();
  if (b.status !== 'requested') return <p class="alert notice">{T.already[b.status] || T.already.other}</p>;
  const answer = (path: string, confirmText: string | null, done: string) => async () => {
    hide();
    if (confirmText && !window.confirm(confirmText)) return;
    const made = await command('/bookings/' + encodeURIComponent(b.id) + path, { auth });
    if (!made) return;
    show('ok', done);
    reload();
  };
  return (
    <>
      <p class="muted">{String(T.expiresAt).replace('{when}', S().when(b.expiresAt ?? '', T.locale))}</p>
      <div class="actions">
        <BusyButton class="pill-btn primary" id="accept" work={answer('/accept', null, T.accepted)}>
          {T.accept}
        </BusyButton>
        <BusyButton class="pill-btn" id="decline" work={answer('/decline', T.declineConfirm, T.declined)}>
          {T.decline}
        </BusyButton>
      </div>
      <p class="muted small">{T.acceptNote}</p>
    </>
  );
}

/**
 * A booking request, for its host (the site's former request.js): the page a request's email links to (`request/#<booking id>`), the stay, the
 * price and when it expires, accepted (POST /bookings/{id}/accept) or declined (POST /bookings/{id}/decline). The API decides.
 */
export default function RequestPage() {
  const show = useAlert(state => state.show);
  const [read, setRead] = useState<Read>({ kind: 'none' });
  const [reads, setReads] = useState(0);
  const id = decodeURIComponent(location.hash.replace(/^#/, ''));
  const auth = S().token.get();
  const T = words();
  useEffect(() => {
    // Another request named in the address bar is another page.
    const reload = () => location.reload();
    window.addEventListener('hashchange', reload);
    return () => window.removeEventListener('hashchange', reload);
  }, []);
  useEffect(() => {
    if (!S().api) return show('notice', T.prelaunch);
    if (!id) return show('error', T.noId);
    if (!auth) return void toLogin();
    let gone = false;
    void (async () => {
      setRead({ kind: 'loading' });
      const r = await S().call<Booking>('/bookings/' + encodeURIComponent(id), { auth });
      if (gone) return;
      if (r.status === 401) return (useSession.getState().signOut(false), toLogin());
      if (r.status === 403 || r.status === 404) return setRead({ kind: 'failed', text: T.notYours });
      if (r.status !== 200 || !r.data) return setRead({ kind: 'failed', text: T.network });
      const b = r.data;
      const me = await S().call<{ id: string }>('/accounts/me', { auth });
      const traveller = me.status === 200 && me.data?.id === b.travellerId;
      const l = await S().call<Listing>('/listings/' + encodeURIComponent(b.listingId), { auth });
      if (gone) return;
      setRead({ kind: 'read', b, traveller, listing: l.status === 200 ? l.data : null });
    })();
    return () => {
      gone = true;
    };
  }, [reads]);
  return (
    <div class="account-col">
      <Alert />
      <div id="request">
        {read.kind === 'loading' && <p class="muted">{T.loading}</p>}
        {read.kind === 'failed' && <p class="alert error">{read.text}</p>}
        {read.kind === 'read' && auth && <Request {...read} auth={auth} reload={() => setReads(n => n + 1)} />}
      </div>
    </div>
  );
}

function Request({
  b,
  traveller,
  listing,
  auth,
  reload,
}: {
  b: Booking;
  traveller: boolean;
  listing: Listing | null;
  auth: string;
  reload: () => void;
}) {
  const T = words();
  const keep = S().keep;
  const nights = Math.round((Date.parse(b.checkOut) - Date.parse(b.checkIn)) / 86400000);
  const guests = b.guests + (b.children || 0);
  const day = (iso: string) => S().day(iso, T.locale);
  return (
    <>
      <p class="kicker">{T.kicker}</p>
      <h1>{listing ? listing.title : T.aListing}</h1>
      {listing && (
        <p class="muted">
          {listing.city} ·{' '}
          <a href={`../${traveller ? 'listing' : 'host'}/${keep}#${encodeURIComponent(b.listingId)}`}>{T.seeListing}</a>
        </p>
      )}
      <section class="auth-card">
        <dl class="approval-args">
          <dt>{T.dates}</dt>
          <dd>
            {day(b.checkIn)} → {day(b.checkOut)} · {String(T.nights).replace('{n}', String(nights))}
          </dd>
          <dt>{T.guests}</dt>
          <dd>{guests}</dd>
          <dt>{T.total}</dt>
          <dd>{b.total === 0 ? T.freeStay : S().money(b.total, b.currency, T.locale)}</dd>
        </dl>
      </section>
      {b.introduction && (
        <section class="auth-card">
          <h2>{T.introduction}</h2>
          <p>{b.introduction}</p>
        </section>
      )}
      {b.event && (
        <section class="auth-card">
          <h2>{T.event.title}</h2>
          <p>{eventSaid(b.event)}</p>
        </section>
      )}
      {!traveller && b.event && (b.event.deposit ?? 0) > 0 && b.status === 'confirmed' ? (
        <HostDepositCard bookingId={b.id} auth={auth} />
      ) : (
        <section class="auth-card" id="deposit" hidden />
      )}
      <div id="decision">
        {traveller ? (
          // The traveller who asked reads the request here too, and answers nothing: their booking is on their own page.
          <p class="alert notice">
            {T.yourRequest} <a href={`../bookings/${keep}#${encodeURIComponent(b.id)}`}>{T.seeBooking}</a>
          </p>
        ) : (
          <Decision b={b} auth={auth} reload={reload} />
        )}
      </div>
    </>
  );
}
