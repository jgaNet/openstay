import type { ComponentChildren } from 'preact';
import { useEffect, useReducer, useRef } from 'preact/hooks';

import { akosteView, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';
import { Badge } from '@web/components/atoms/Badge';
import { CountTiles } from '@web/components/molecules/CountTiles';
import { StayCard } from '@web/components/molecules/StayCard';
import { OccupancyTable, type HostListing, type Occupancy } from '@web/components/organisms/OccupancyTable';
import { calendarDay, daysBetween, instant, plusDays } from '@web/lib/dates';

/**
 * Akoste's host dashboard, an MCP Apps view (ADR 135, ADR 232): the bookings show_host_dashboard answers for a host over a range —
 * the requests waiting for them, the arrivals and departures, the payments still due — and each listing's occupancy over the same
 * range. Presentation only: it counts what it was answered and decides nothing. To name the listings and show their occupancy it
 * reads two other tools through the host (get_my_listings, get_host_occupancy), with the host's own connection; without them it
 * shows the bookings alone. Accepting or declining a request, and opening a booking, are the person's request sent in the
 * conversation (ui/message): the model reads the booking and asks for their approval on Akoste's page (ADR 100).
 */
interface Words extends ViewTexts {
  title: string;
  range: (from: string, to: string) => string;
  previous: string;
  next: string;
  counts: string;
  requests: string;
  arrivals: string;
  departures: string;
  due: string;
  noRequest: string;
  noArrival: string;
  noDeparture: string;
  noDue: string;
  noListing: string;
  noListings: string;
  elsewhere: string;
  elsewhereBadge: (channel?: string | null) => string;
  elsewhereStay: (from: string, to: string, guests?: number | null) => string;
  noElsewhere: string;
  ofElsewhere: (n: number) => string;
  listings: string;
  listing: string;
  status: string;
  nights: string;
  occupancy: string;
  ofNights: (booked: number, available: number) => string;
  percent: (n: number) => string;
  noOccupancy: string;
  unnamed: (id: string) => string;
  listingStatus: Record<string, string>;
  stay: (from: string, to: string, guests: number) => string;
  answerBy: (when: string) => string;
  payment: Record<string, string>;
  accept: string;
  decline: string;
  open: string;
  ask: Record<'accept' | 'decline' | 'open', (title: string, from: string, to: string) => string>;
  asked: string;
  notAsked: string;
  approval: string;
}

/** A booking of the host's over the range, or a stay taken elsewhere (`elsewhere: true`), without the traveller's contact. */
interface Entry {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  status: string;
  total: number;
  currency: string;
  expiresAt?: string;
  payment?: { status: string } | null;
  elsewhere?: boolean;
  channel?: string | null;
  amount?: number | null;
}

interface Answer {
  items: Entry[];
}

const TEXTS: { fr: Words; en: Words } = {
  fr: {
    loading: 'Chargement du tableau de bord…',
    refreshing: 'Actualisation…',
    refresh: 'Actualiser',
    refreshed: 'Tableau de bord actualisé.',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé cette lecture',
    failed: 'La lecture n’a pas abouti.',
    cancelled: 'La lecture a été annulée.',
    colon: ' : ',
    title: 'Tableau de bord',
    range: (from, to) => `Du ${from} au ${to}`,
    previous: 'Période précédente',
    next: 'Période suivante',
    counts: 'En chiffres',
    requests: 'Demandes en attente',
    arrivals: 'Arrivées',
    departures: 'Départs',
    due: 'Paiements attendus',
    noRequest: 'Aucune demande en attente.',
    noArrival: 'Aucune arrivée sur la période.',
    noDeparture: 'Aucun départ sur la période.',
    noDue: 'Aucun paiement attendu.',
    noListing: 'Aucune annonce pour l’instant.',
    noListings: 'Vos annonces n’ont pas pu être lues.',
    elsewhere: 'Séjours pris ailleurs',
    elsewhereBadge: channel => `Ailleurs${channel ? ` · ${channel}` : ''}`,
    elsewhereStay: (from, to, guests) =>
      `${from} → ${to}${guests ? ` · ${guests} voyageur${guests > 1 ? 's' : ''}` : ''}`,
    noElsewhere: 'Aucun séjour pris ailleurs sur la période.',
    ofElsewhere: n => ` dont ${n} ailleurs`,
    listings: 'Vos annonces',
    listing: 'Annonce',
    status: 'Statut',
    nights: 'Nuits réservées',
    occupancy: 'Occupation',
    ofNights: (booked, available) => `${booked} / ${available}`,
    percent: n => `${n} %`,
    noOccupancy: 'L’occupation des annonces n’a pas pu être lue.',
    unnamed: id => `Annonce ${id}`,
    listingStatus: { draft: 'Brouillon', published: 'Publiée', suspended: 'Suspendue', archived: 'Archivée' },
    stay: (from, to, guests) => `${from} → ${to} · ${guests} voyageur${guests > 1 ? 's' : ''}`,
    answerBy: when => `Réponse attendue avant le ${when}`,
    payment: {
      due: 'À payer',
      pending: 'Paiement en cours',
      requires_action: 'Action requise',
      paid: 'Payée',
      declared: 'Payée directement',
    },
    accept: 'Accepter',
    decline: 'Refuser',
    open: 'Voir',
    ask: {
      accept: (title, from, to) => `Je veux accepter la demande de réservation pour « ${title} », du ${from} au ${to}.`,
      decline: (title, from, to) => `Je veux refuser la demande de réservation pour « ${title} », du ${from} au ${to}.`,
      open: (title, from, to) => `Montre-moi la réservation de « ${title} », du ${from} au ${to}.`,
    },
    asked: 'Demande envoyée dans la conversation.',
    notAsked: 'L’hôte de la conversation n’a pas transmis la demande.',
    approval: 'Accepter une demande se confirme sur la page d’approbation d’Akoste.',
  },
  en: {
    loading: 'Loading the dashboard…',
    refreshing: 'Refreshing…',
    refresh: 'Refresh',
    refreshed: 'Dashboard refreshed.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused this read',
    failed: 'The read did not complete.',
    cancelled: 'The read was cancelled.',
    colon: ': ',
    title: 'Dashboard',
    range: (from, to) => `${from} to ${to}`,
    previous: 'Previous period',
    next: 'Next period',
    counts: 'At a glance',
    requests: 'Requests waiting',
    arrivals: 'Arrivals',
    departures: 'Departures',
    due: 'Payments due',
    noRequest: 'No request waiting.',
    noArrival: 'No arrival in this period.',
    noDeparture: 'No departure in this period.',
    noDue: 'No payment due.',
    noListing: 'No listing yet.',
    noListings: 'Your listings could not be read.',
    elsewhere: 'Stays taken elsewhere',
    elsewhereBadge: channel => `Elsewhere${channel ? ` · ${channel}` : ''}`,
    elsewhereStay: (from, to, guests) => `${from} → ${to}${guests ? ` · ${guests} guest${guests > 1 ? 's' : ''}` : ''}`,
    noElsewhere: 'No stay taken elsewhere in this period.',
    ofElsewhere: n => `, ${n} elsewhere`,
    listings: 'Your listings',
    listing: 'Listing',
    status: 'Status',
    nights: 'Nights booked',
    occupancy: 'Occupancy',
    ofNights: (booked, available) => `${booked} / ${available}`,
    percent: n => `${n}%`,
    noOccupancy: 'The listings’ occupancy could not be read.',
    unnamed: id => `Listing ${id}`,
    listingStatus: { draft: 'Draft', published: 'Published', suspended: 'Suspended', archived: 'Archived' },
    stay: (from, to, guests) => `${from} → ${to} · ${guests} guest${guests > 1 ? 's' : ''}`,
    answerBy: when => `Answer expected before ${when}`,
    payment: {
      due: 'Due',
      pending: 'Payment under way',
      requires_action: 'Action needed',
      paid: 'Paid',
      declared: 'Paid directly',
    },
    accept: 'Accept',
    decline: 'Decline',
    open: 'Open',
    ask: {
      accept: (title, from, to) => `I want to accept the booking request for “${title}”, from ${from} to ${to}.`,
      decline: (title, from, to) => `I want to decline the booking request for “${title}”, from ${from} to ${to}.`,
      open: (title, from, to) => `Show me the booking of “${title}”, from ${from} to ${to}.`,
    },
    asked: 'Request sent in the conversation.',
    notAsked: 'The conversation’s host did not pass the request on.',
    approval: 'Accepting a request is confirmed on Akoste’s approval page.',
  },
};

/** What the two reads beside answered: undefined while asked, false once they could not be read. */
interface Reads {
  listings: Map<string, HostListing> | false | undefined | null; // null: not asked yet
  occupancy: Map<string, Map<string, Occupancy> | false | undefined>; // `${from}/${to}` → the range's
}

function HostDashboard({ data: answer, kit, refreshed }: ViewProps<Answer, Words>) {
  const { t } = kit;
  const lang = document.documentElement.lang || 'fr';
  const reads = useRef<Reads>({ listings: null, occupancy: new Map() }).current;
  // A read that answers late draws the latest answer, never an older one.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  // A stay taken elsewhere comes marked (elsewhere: true): it is shown apart, never counted as a booking here.
  const all = Array.isArray(answer.items) ? answer.items : [];
  const bookings = all.filter(booking => !booking.elsewhere);
  const elsewhere = all.filter(stay => stay.elsewhere);
  const { from, to } = kit.input as { from?: string; to?: string };
  const key = `${from}/${to}`;
  const day = (date: string) => calendarDay(date, lang, { day: 'numeric', month: 'short' });
  const { listings } = reads;
  const titleOf = (id: string) => (listings && listings.get(id) ? listings.get(id)!.title : t.unnamed(id));
  const ask = async (words: Words['ask']['open'], booking: Entry) =>
    kit.status(
      (await kit.message(words(titleOf(booking.listingId), day(booking.checkIn), day(booking.checkOut)), {
        bookingId: booking.id,
      }))
        ? t.asked
        : t.notAsked,
    );
  const ranged = typeof from === 'string' && typeof to === 'string';
  const inRange = (date: string) => ranged && date >= from! && date < to!;

  const requests = bookings.filter(booking => booking.status === 'requested');
  const arrivals = bookings.filter(booking => booking.status === 'confirmed' && inRange(booking.checkIn));
  const departures = bookings.filter(
    booking => booking.status === 'confirmed' && ranged && booking.checkOut > from! && booking.checkOut <= to!,
  );
  const due = bookings.filter(
    booking => booking.payment && (booking.payment.status === 'due' || booking.payment.status === 'requires_action'),
  );

  // The two other reads: once, and again on a refresh; a redraw when they answer, what is known shown meanwhile.
  const readOccupancy = (again: boolean) => {
    if (!from || !to) return;
    const range = `${from}/${to}`;
    if (reads.occupancy.has(range) && !again) return;
    if (!reads.occupancy.has(range)) reads.occupancy.set(range, undefined);
    void kit.call('get_host_occupancy', { from, to }).then(read => {
      if (read && Array.isArray(read.items))
        reads.occupancy.set(range, new Map(read.items.map((entry: Occupancy) => [entry.listingId, entry])));
      else if (!reads.occupancy.get(range)) reads.occupancy.set(range, false);
      redraw(0);
    });
  };
  useEffect(() => {
    if (refreshed) kit.status(t.refreshed!);
    if (reads.listings === null || refreshed) {
      if (reads.listings === null) reads.listings = undefined;
      void kit.call('get_my_listings').then(read => {
        if (read && Array.isArray(read.items))
          reads.listings = new Map(read.items.map((listing: HostListing) => [listing.id, listing]));
        else if (!reads.listings) reads.listings = false;
        redraw(0);
      });
    }
    readOccupancy(refreshed);
  }, [answer]);
  // The arguments may come after the answer: the occupancy is read for the range once it is known.
  useEffect(() => readOccupancy(false), [from, to]);

  const item = (booking: Entry, actions: ComponentChildren) => (
    <StayCard
      key={booking.id}
      class="booking"
      data-booking={booking.id}
      title={titleOf(booking.listingId)}
      stay={t.stay(day(booking.checkIn), day(booking.checkOut), booking.guests)}
    >
      <div class="row">
        <strong>{kit.money(booking.total, booking.currency)}</strong>
        {booking.payment ? (
          <Badge status={booking.payment.status === 'paid' ? 'published' : 'draft'}>
            {t.payment[booking.payment.status] || booking.payment.status}
          </Badge>
        ) : null}
      </div>
      {booking.status === 'requested' && booking.expiresAt ? (
        <p class="muted">{t.answerBy(instant(booking.expiresAt, lang))}</p>
      ) : null}
      <div class="row">{actions}</div>
    </StayCard>
  );
  const button = (action: string, text: string, words: Words['ask']['open'], booking: Entry) => (
    <button type="button" data-action={action} onClick={() => void ask(words, booking)}>
      {text}
    </button>
  );
  const open = (booking: Entry) => button('open', t.open, t.ask.open, booking);
  const list = (label: string, shown: Entry[], empty: string, name: string, actions = open) =>
    shown.length ? (
      <ul class="bookings" aria-label={label}>
        {shown.map(booking => item(booking, actions(booking)))}
      </ul>
    ) : (
      <p class="muted" data-empty={name}>
        {empty}
      </p>
    );

  const shift = (sign: number) => () => {
    const length = daysBetween(from!, to!);
    void kit.read({ ...kit.input, from: plusDays(from!, sign * length), to: plusDays(to!, sign * length) });
  };

  return (
    <>
      <h1>{t.title}</h1>
      {from && to ? (
        <p class="muted" id="range">
          {t.range(day(from), day(plusDays(to, -1)))}
        </p>
      ) : null}
      {from && to ? (
        <div class="nav-range">
          <button type="button" id="previous" onClick={shift(-1)}>
            {`‹ ${t.previous}`}
          </button>
          <button type="button" id="next" onClick={shift(1)}>
            {`${t.next} ›`}
          </button>
        </div>
      ) : null}
      <CountTiles
        label={t.counts}
        tiles={[
          { name: 'requests', count: String(requests.length), label: t.requests },
          { name: 'arrivals', count: String(arrivals.length), label: t.arrivals },
          { name: 'departures', count: String(departures.length), label: t.departures },
          { name: 'due', count: String(due.length), label: t.due },
        ]}
      />
      <h2>{t.requests}</h2>
      {list(t.requests, requests, t.noRequest, 'requests', booking => (
        <>
          {button('accept', t.accept, t.ask.accept, booking)}
          {button('decline', t.decline, t.ask.decline, booking)}
          {open(booking)}
        </>
      ))}
      {requests.length ? <p class="muted">{t.approval}</p> : null}
      <h2>{t.arrivals}</h2>
      {list(t.arrivals, arrivals, t.noArrival, 'arrivals')}
      <h2>{t.departures}</h2>
      {list(t.departures, departures, t.noDeparture, 'departures')}
      <h2>{t.due}</h2>
      {list(t.due, due, t.noDue, 'due')}
      <h2>{t.elsewhere}</h2>
      {elsewhere.length ? (
        <ul class="bookings" aria-label={t.elsewhere}>
          {elsewhere.map(stay => (
            <StayCard
              key={stay.id}
              class="booking"
              data-elsewhere={stay.id}
              title={titleOf(stay.listingId)}
              stay={t.elsewhereStay(day(stay.checkIn), day(stay.checkOut), stay.guests)}
            >
              <div class="row">
                <Badge status="draft">{t.elsewhereBadge(stay.channel)}</Badge>
                {stay.amount !== null && stay.amount !== undefined && stay.currency ? (
                  <strong>{kit.money(stay.amount, stay.currency)}</strong>
                ) : null}
              </div>
            </StayCard>
          ))}
        </ul>
      ) : (
        <p class="muted" data-empty="elsewhere">
          {t.noElsewhere}
        </p>
      )}
      <h2>{t.listings}</h2>
      <OccupancyTable
        listings={listings}
        occupancy={from && to ? reads.occupancy.get(key) : null}
        titleOf={titleOf}
        words={t}
      />
      <Toolbar />
    </>
  );
}

akosteView<Answer, Words>({
  appName: 'akoste-host-dashboard',
  tool: 'show_host_dashboard',
  texts: TEXTS,
  argsOf: (_answer, input) => (input.from && input.to ? { from: input.from, to: input.to } : null),
  isAnswer: answer => answer && Array.isArray(answer.items),
  View: HostDashboard,
});
