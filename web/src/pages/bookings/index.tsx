import { useEffect, useState } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { BackToAssistant } from '@web/components/organisms/BackToAssistant';
import { BookingDetail } from '@web/components/organisms/BookingDetail';
import { MyBookingsList } from '@web/components/organisms/MyBookingsList';
import { lang, S, words } from '@web/lib/akoste';
import { B } from '@web/lib/myBookings';
import { useAlert } from '@web/stores/alert';
import { useMyBookings } from '@web/stores/myBookings';

const COPY = {
  fr: {
    tabs: 'Mes réservations',
    traveller: 'En voyageur',
    host: 'En hôte',
    title: 'Mes réservations',
    lede: "Chaque séjour, ce qu'il coûte ligne par ligne, et où en est son paiement.",
    back: '← Toutes mes réservations',
  },
  en: {
    tabs: 'My bookings',
    traveller: 'As a traveller',
    host: 'As a host',
    title: 'My bookings',
    lede: 'Each stay, what it costs line by line, and where its payment stands.',
    back: '← All my bookings',
  },
};

type Start =
  | { kind: 'prelaunch' }
  | { kind: 'leaving' }
  | { kind: 'signedIn'; auth: string; goBack: { client: string | null } | null; returned: string };

/** What the page begins with (the site's former bookings.js), once: the API, a donor sent back here, the token, the assistant to go back to. */
function start(): Start {
  if (!S().api) return { kind: 'prelaunch' };
  // The provider sends a donor back here too, with the donation's reference (ADR 139): their donation is on its own page.
  const returned = S().params.get('reference') || '';
  if (/^(monthly-)?donation:/.test(returned)) {
    location.href = '../donate/?returned' + S().keep.replace('?', '&');
    return { kind: 'leaving' };
  }
  const auth = S().token.get();
  if (!auth) {
    location.href = '../login/' + S().keep;
    return { kind: 'leaving' };
  }
  // Back from the provider's page after an assistant asked for the payment: the booking is shown, and once it reads paid, the
  // person is sent back to the assistant.
  const goBack = B().returnTo.take(returned);
  if (goBack && !location.hash) history.replaceState(null, '', location.pathname + location.search + '#' + returned);
  useMyBookings.setState({ id: location.hash.replace(/^#/, '') });
  return { kind: 'signedIn', auth, goBack, returned };
}

/**
 * My bookings (the site's former bookings.js): the list (GET /bookings/mine) and one booking with its payment (GET /bookings/{id}), chosen by
 * the hash (#<id>). Paying goes to the provider's page; a direct transfer sends its proof. The page decides nothing.
 */
export default function BookingsPage() {
  const copy = COPY[lang()];
  const [begun] = useState(start);
  const { id, reads, offlineAt } = useMyBookings();
  useEffect(() => {
    if (begun.kind === 'prelaunch') return useAlert.getState().show('notice', words().prelaunch);
    if (begun.kind !== 'signedIn') return;
    // A new address, the network back, or the page shown again from the browser's cache: the page is read again.
    const route = () => {
      useAlert.getState().hide();
      useMyBookings.getState().read();
    };
    const shown = (e: PageTransitionEvent) => e.persisted && route();
    window.addEventListener('hashchange', route);
    window.addEventListener('online', route);
    window.addEventListener('pageshow', shown);
    return () => {
      window.removeEventListener('hashchange', route);
      window.removeEventListener('online', route);
      window.removeEventListener('pageshow', shown);
    };
  }, []);
  const signedIn = begun.kind === 'signedIn' ? begun : null;
  const one = Boolean(signedIn && id);
  const offline = offlineAt ? 'offline-copy' : '';
  return (
    <div class="account-col">
      <Alert />
      <section id="list" hidden={one} class={!one && signedIn ? offline : undefined}>
        <nav class="sub-tabs" data-when="host" aria-label={copy.tabs}>
          <a href="../bookings/" aria-current="page">
            {copy.traveller}
          </a>
          <a href={'../host-bookings/' + S().keep} data-nav-keep>
            {copy.host}
          </a>
        </nav>
        <h1>{copy.title}</h1>
        <p class="lede">{copy.lede}</p>
        {signedIn && !one ? <MyBookingsList key={reads} auth={signedIn.auth} /> : <div id="list-body" />}
      </section>
      <section id="one" hidden={!one} class={one ? offline : undefined}>
        <a class="back" href="#">
          {copy.back}
        </a>
        {signedIn?.goBack && (
          <BackToAssistant bookingId={signedIn.returned} client={signedIn.goBack.client} auth={signedIn.auth} />
        )}
        {signedIn && one ? <BookingDetail key={reads} id={id} auth={signedIn.auth} /> : <div id="one-body" />}
      </section>
    </div>
  );
}
