import { useEffect } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { BookingSourcesTool } from '@web/components/organisms/host/BookingSourcesTool';
import { ElsewhereFiguresTool } from '@web/components/organisms/host/ElsewhereFiguresTool';
import { HostPagesTool } from '@web/components/organisms/host/HostPagesTool';
import { InvoicingTool } from '@web/components/organisms/host/InvoicingTool';
import { ListingCard } from '@web/components/organisms/host/ListingCard';
import { useSignedInBackHere } from '@web/hooks/useSignedInBackHere';
import { lang, S, words } from '@web/lib/akoste';
import { useHost } from '@web/stores/host';

const COPY = {
  fr: {
    title: 'Mes annonces',
    lede: 'Chaque annonce, et où en est sa vérification par Akoste.',
    payouts: 'Mes reversements',
    bookings: 'Réservations reçues',
    back: '← Toutes mes annonces',
  },
  en: {
    title: 'My listings',
    lede: 'Each listing, and where its verification by Akoste stands.',
    payouts: 'My payouts',
    bookings: 'Bookings received',
    back: '← All my listings',
  },
};

/** The listings, or what the page says instead: loading, not a host, none, the API out of reach. */
function Listings({ auth }: { auth: string }) {
  const T = words();
  const { phase, listings, units, named } = useHost();
  if (phase === 'idle' || phase === 'loading') return <p class="muted">{T.loading}</p>;
  if (phase === 'notAHost')
    return (
      <div class="empty">
        <p>{T.notAHost}</p>
        <a class="pill-btn primary" href="../signup/?role=host">
          {T.becomeHost}
        </a>
      </div>
    );
  if (phase === 'failed') return <p class="alert error">{T.network}</p>;
  if (!listings.length)
    return (
      <div class="empty">
        <p>{T.none}</p>
      </div>
    );
  return (
    <>
      {listings.map(l => (
        <ListingCard key={l.id} listing={l} unit={units.get(l.id)} open={named === l.id} auth={auth} />
      ))}
    </>
  );
}

/**
 * My listings, for a host (the site's former host.js, the site's former host-invoicing.js): each listing's photos, its place, its settings, its arrival,
 * how it is let and booked, the calendars it follows and the stays taken elsewhere, and where its verification stands; each
 * listing on a page of its own (`#<listing id>`); then the host's page, where the bookings came from, the figures of the stays
 * taken elsewhere and the invoicing. The page decides nothing: every state and refusal is the API's, in the page's words.
 */
export default function HostPage() {
  const auth = useSignedInBackHere('../login/');
  const copy = COPY[lang()];
  const { phase, listings, units, named, load, follow } = useHost();
  const one = phase === 'read' && listings.some(l => l.id === named);

  useEffect(() => {
    if (auth) void load(auth);
  }, [auth, load]);
  // The address bar names the listing, so its page can be kept, sent, and left with the browser's back button.
  useEffect(() => {
    window.addEventListener('hashchange', follow);
    window.addEventListener('popstate', follow);
    return () => {
      window.removeEventListener('hashchange', follow);
      window.removeEventListener('popstate', follow);
    };
  }, [follow]);
  useEffect(() => {
    if (phase !== 'read') return;
    document.documentElement.classList.toggle('one-listing', one);
    if (one) window.scrollTo(0, 0);
  }, [phase, one, named]);

  const read = Boolean(auth) && phase === 'read';
  return (
    <div class="account-col">
      <h1>{copy.title}</h1>
      <p class="lede">
        {copy.lede}{' '}
        <a href={'payouts/' + S().keep} data-keep="">
          {copy.payouts}
        </a>{' '}
        ·{' '}
        <a href={'../host-bookings/' + S().keep} data-keep="">
          {copy.bookings}
        </a>
      </p>
      <Alert />
      <a
        class="back"
        id="all-listings"
        href={auth ? location.pathname + S().keep : './'}
        hidden={!one}
        onClick={event => {
          event.preventDefault();
          history.pushState(null, '', location.pathname + location.search);
          follow();
        }}
      >
        {copy.back}
      </a>
      <div id="list">{auth && <Listings auth={auth} />}</div>
      <div id="host-page-tool">{read && auth && <HostPagesTool listings={listings} units={units} auth={auth} />}</div>
      <div id="sources-tool">{read && auth && <BookingSourcesTool auth={auth} />}</div>
      <div id="elsewhere-tool">{read && auth && listings.length > 0 && <ElsewhereFiguresTool auth={auth} />}</div>
      {auth ? <InvoicingTool auth={auth} /> : <section class="auth-card" id="invoicing" hidden />}
    </div>
  );
}
