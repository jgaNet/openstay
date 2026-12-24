import type { ComponentChildren } from 'preact';
import { useEffect, useReducer, useRef } from 'preact/hooks';

import { akosteView, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';
import { Badge } from '@web/components/atoms/Badge';
import { CountTiles } from '@web/components/molecules/CountTiles';
import { StayCard } from '@web/components/molecules/StayCard';
import { calendarDay, instant } from '@web/lib/dates';

/**
 * Akoste's traveller dashboard, an MCP Apps view (ADR 135, ADR 232): the bookings show_traveller_dashboard answers for a traveller,
 * each with where its stay stands on Akoste's date (stay) — the next stay, what is theirs to do (a payment due, an arrival to
 * confirm, a request waiting for its host), the other stays to come and the past trips — with their favourites beside.
 * Presentation only: it sorts what it was answered by the stay the server gave, reads no clock and decides nothing. To name the
 * places, and to know what is to do, it reads other tools through the host, with the traveller's own connection
 * (get_accommodation_details, get_booking_payment, get_arrival_instructions, get_my_favourites, get_unread_messages); without one,
 * it shows what it has. Paying, confirming an arrival and opening a booking are the person's request sent in the conversation
 * (ui/message): the model reads the booking and asks for their approval on Akoste's page (ADR 100).
 */
type About = (title: string, from: string, to: string) => string;
interface Words extends ViewTexts {
  title: string;
  counts: string;
  coming: string;
  todo: string;
  unread: string;
  favourites: string;
  next: string;
  noNext: string;
  ongoing: string;
  upcoming: string;
  requested: string;
  stay: (from: string, to: string, guests: number) => string;
  nothingToDo: string;
  payBy: (when: string) => string;
  payNow: string;
  payAction: string;
  waiting: (when: string) => string;
  arrival: string;
  noOtherComing: string;
  noFavourite: string;
  noFavourites: string;
  perNight: (price: string) => string;
  past: string;
  noPast: string;
  place: (id: string) => string;
  payment: Record<string, string>;
  open: string;
  pay: string;
  confirm: string;
  instructions: string;
  write: string;
  passport: string;
  ask: {
    open: About;
    pay: About;
    confirm: About;
    instructions: About;
    write: About;
    listing: (title: string) => string;
    passport: string;
  };
  asked: string;
  notAsked: string;
  approval: string;
}

/** A booking of the traveller's, with where its stay stands (`stay`), without the host's contact or what binds an approval. */
interface Trip {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  total: number;
  currency: string;
  status: string;
  stay?: 'upcoming' | 'ongoing' | 'past' | string;
  expiresAt?: string;
}

interface Answer {
  items: Trip[];
}

const TEXTS: { fr: Words; en: Words } = {
  fr: {
    loading: 'Chargement de vos voyages…',
    refreshing: 'Actualisation…',
    refresh: 'Actualiser',
    refreshed: 'Tableau de bord actualisé.',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé cette lecture',
    failed: 'La lecture n’a pas abouti.',
    cancelled: 'La lecture a été annulée.',
    colon: ' : ',
    title: 'Mes voyages',
    counts: 'En chiffres',
    coming: 'Séjours à venir',
    todo: 'À faire',
    unread: 'Messages non lus',
    favourites: 'Favoris',
    next: 'Prochain séjour',
    noNext: 'Aucun séjour à venir. Demandez à l’assistant de chercher un logement.',
    ongoing: 'En cours',
    upcoming: 'À venir',
    requested: 'En attente de l’hôte',
    stay: (from, to, guests) => `${from} → ${to} · ${guests} voyageur${guests > 1 ? 's' : ''}`,
    nothingToDo: 'Rien à faire pour l’instant.',
    payBy: when => `Paiement à faire avant le ${when}`,
    payNow: 'Paiement à faire',
    payAction: 'Le paiement demande une action de votre part',
    waiting: when => `En attente de la réponse de l’hôte${when ? `, avant le ${when}` : ''}`,
    arrival: 'Confirmez votre arrivée une fois sur place',
    noOtherComing: 'Pas d’autre séjour à venir.',
    noFavourite: 'Aucun favori pour l’instant.',
    noFavourites: 'Les favoris n’ont pas pu être lus.',
    perNight: price => `${price} la nuit`,
    past: 'Voyages passés',
    noPast: 'Aucun voyage passé pour l’instant.',
    place: id => `Logement ${id}`,
    payment: {
      due: 'À payer',
      pending: 'Paiement en cours',
      requires_action: 'Action requise',
      paid: 'Payé',
      declared: 'Payé directement',
    },
    open: 'Voir',
    pay: 'Payer',
    confirm: 'Confirmer mon arrivée',
    instructions: 'Instructions d’arrivée',
    write: 'Écrire à l’hôte',
    passport: 'Voir mon passeport',
    ask: {
      open: (title, from, to) => `Montre-moi ma réservation à « ${title} », du ${from} au ${to}.`,
      pay: (title, from, to) => `Je veux payer ma réservation à « ${title} », du ${from} au ${to}.`,
      confirm: title => `Je veux confirmer mon arrivée à « ${title} ».`,
      instructions: title => `Montre-moi les instructions d’arrivée à « ${title} ».`,
      write: title => `Je veux écrire à l’hôte de « ${title} ».`,
      listing: title => `Montre-moi l’annonce « ${title} ».`,
      passport: 'Montre-moi mon passeport.',
    },
    asked: 'Demande envoyée dans la conversation.',
    notAsked: 'L’hôte de la conversation n’a pas transmis la demande.',
    approval: 'Payer ou confirmer une arrivée se confirme sur la page d’approbation d’Akoste.',
  },
  en: {
    loading: 'Loading your trips…',
    refreshing: 'Refreshing…',
    refresh: 'Refresh',
    refreshed: 'Dashboard refreshed.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused this read',
    failed: 'The read did not complete.',
    cancelled: 'The read was cancelled.',
    colon: ': ',
    title: 'My trips',
    counts: 'At a glance',
    coming: 'Stays to come',
    todo: 'To do',
    unread: 'Unread messages',
    favourites: 'Favourites',
    next: 'Next stay',
    noNext: 'No stay to come. Ask the assistant to find a place.',
    ongoing: 'Under way',
    upcoming: 'To come',
    requested: 'Waiting for the host',
    stay: (from, to, guests) => `${from} → ${to} · ${guests} guest${guests > 1 ? 's' : ''}`,
    nothingToDo: 'Nothing to do for now.',
    payBy: when => `Payment due before ${when}`,
    payNow: 'Payment due',
    payAction: 'The payment needs an action from you',
    waiting: when => `Waiting for the host’s answer${when ? `, before ${when}` : ''}`,
    arrival: 'Confirm your arrival once you are there',
    noOtherComing: 'No other stay to come.',
    noFavourite: 'No favourite yet.',
    noFavourites: 'The favourites could not be read.',
    perNight: price => `${price} a night`,
    past: 'Past trips',
    noPast: 'No past trip yet.',
    place: id => `Place ${id}`,
    payment: {
      due: 'Due',
      pending: 'Payment under way',
      requires_action: 'Action needed',
      paid: 'Paid',
      declared: 'Paid directly',
    },
    open: 'Open',
    pay: 'Pay',
    confirm: 'Confirm my arrival',
    instructions: 'Arrival instructions',
    write: 'Write to the host',
    passport: 'See my passport',
    ask: {
      open: (title, from, to) => `Show me my booking at “${title}”, from ${from} to ${to}.`,
      pay: (title, from, to) => `I want to pay for my booking at “${title}”, from ${from} to ${to}.`,
      confirm: title => `I want to confirm my arrival at “${title}”.`,
      instructions: title => `Show me the arrival instructions for “${title}”.`,
      write: title => `I want to write to the host of “${title}”.`,
      listing: title => `Show me the listing “${title}”.`,
      passport: 'Show me my passport.',
    },
    asked: 'Request sent in the conversation.',
    notAsked: 'The conversation’s host did not pass the request on.',
    approval: 'Paying or confirming an arrival is confirmed on Akoste’s approval page.',
  },
};

interface Favourite {
  id: string;
  title?: string;
  city?: string;
  nightlyPrice?: number;
  currency?: string;
}

/** What the other reads answered, kept across drawings: undefined while asked, null when it could not be read. */
interface Reads {
  places: Map<string, { title: string; city: string | null } | null | undefined>;
  payments: Map<string, { status: string; dueBy?: string } | null | undefined>;
  arrivals: Map<string, { confirmable: boolean; arrival?: unknown } | null | undefined>;
  favourites: Favourite[] | null | undefined;
  unread: number | null | undefined;
}

const byCheckIn = (a: Trip, b: Trip) => (a.checkIn < b.checkIn ? -1 : a.checkIn > b.checkIn ? 1 : 0);

function TravellerDashboard({ data: answer, kit, refreshed }: ViewProps<Answer, Words>) {
  const { t } = kit;
  const lang = document.documentElement.lang || 'fr';
  const reads = useRef<Reads>({
    places: new Map(),
    payments: new Map(),
    arrivals: new Map(),
    favourites: undefined,
    unread: undefined,
  }).current;
  // A read that answers late draws the latest answer, never an older one.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const day = (date: string) => calendarDay(date, lang, { day: 'numeric', month: 'short' });
  const ask = async (text: string, context?: Record<string, unknown>) =>
    kit.status((await kit.message(text, context)) ? t.asked : t.notAsked);
  const titleOf = (id: string) => reads.places.get(id)?.title ?? t.place(id);
  const about = (words: About, b: Trip) =>
    void ask(words(titleOf(b.listingId), day(b.checkIn), day(b.checkOut)), { bookingId: b.id });

  // Where each stay stands is the server's word (stay); the view only sorts by it.
  const bookings = Array.isArray(answer.items) ? answer.items : [];
  const live = bookings.filter(
    b => (b.status === 'confirmed' || b.status === 'requested') && (b.stay === 'upcoming' || b.stay === 'ongoing'),
  );
  const coming = [
    ...live.filter(b => b.stay === 'ongoing').sort(byCheckIn),
    ...live.filter(b => b.stay === 'upcoming').sort(byCheckIn),
  ];
  const next = coming.find(b => b.status === 'confirmed') || coming[0] || null;
  const others = coming.filter(b => b !== next);
  const past = bookings
    .filter(b => b.status === 'confirmed' && b.stay === 'past')
    .sort(byCheckIn)
    .reverse();

  // The other reads: each once, and again on a refresh; a redraw when one answers, what is known shown meanwhile.
  useEffect(() => {
    if (refreshed) kit.status(t.refreshed!);
    const again = refreshed;
    for (const id of new Set([...coming, ...past].map(b => b.listingId)))
      if (!reads.places.has(id) || again) {
        if (!reads.places.has(id)) reads.places.set(id, undefined);
        void kit.call('get_accommodation_details', { listingId: id, language: lang.slice(0, 2) }).then(listing => {
          if (listing && typeof listing.title === 'string')
            reads.places.set(id, { title: listing.title, city: listing.city || null });
          else if (!reads.places.get(id)) reads.places.set(id, null);
          redraw(0);
        });
      }
    for (const b of coming.filter(each => each.status === 'confirmed')) {
      if (!reads.payments.has(b.id) || again) {
        if (!reads.payments.has(b.id)) reads.payments.set(b.id, undefined);
        void kit.call('get_booking_payment', { bookingId: b.id }).then(payment => {
          reads.payments.set(b.id, payment && typeof payment.status === 'string' ? payment : null);
          redraw(0);
        });
      }
      if (b.stay === 'ongoing' && (!reads.arrivals.has(b.id) || again)) {
        if (!reads.arrivals.has(b.id)) reads.arrivals.set(b.id, undefined);
        void kit.call('get_arrival_instructions', { bookingId: b.id }).then(arrival => {
          reads.arrivals.set(b.id, arrival && typeof arrival.confirmable === 'boolean' ? arrival : null);
          redraw(0);
        });
      }
    }
    if (reads.favourites === undefined || again)
      void kit.call('get_my_favourites').then(read => {
        reads.favourites = read && Array.isArray(read.items) ? read.items : null;
        redraw(0);
      });
    if (reads.unread === undefined || again)
      void kit.call('get_unread_messages').then(read => {
        reads.unread = read && typeof read.total === 'number' ? read.total : null;
        redraw(0);
      });
  }, [answer]);

  const button = (action: string, text: string, onClick: () => void) => (
    <button type="button" data-action={action} onClick={onClick}>
      {text}
    </button>
  );
  const open = (b: Trip) => button('open', t.open, () => about(t.ask.open, b));

  // What is the traveller's to do, from the payment and the arrival each booking answers, as they are known at each drawing.
  const todos: { booking: Trip; text: string; actions: ComponentChildren[] }[] = [];
  for (const b of coming) {
    if (b.status === 'requested') {
      todos.push({ booking: b, text: t.waiting(b.expiresAt ? instant(b.expiresAt, lang) : ''), actions: [] });
      continue;
    }
    const payment = reads.payments.get(b.id);
    if (payment && (payment.status === 'due' || payment.status === 'requires_action'))
      todos.push({
        booking: b,
        text:
          payment.status === 'requires_action'
            ? t.payAction
            : payment.dueBy
              ? t.payBy(instant(payment.dueBy, lang))
              : t.payNow,
        actions: [button('pay', t.pay, () => about(t.ask.pay, b))],
      });
    const arrival = reads.arrivals.get(b.id);
    if (arrival && arrival.confirmable && !arrival.arrival)
      todos.push({
        booking: b,
        text: t.arrival,
        actions: [button('confirm', t.confirm, () => about(t.ask.confirm, b))],
      });
  }

  const badge = (b: Trip) => {
    if (b.status === 'requested') return <Badge status="draft">{t.requested}</Badge>;
    const payment = reads.payments.get(b.id);
    return (
      <span class="row">
        <Badge status={b.stay === 'ongoing' ? 'published' : 'draft'}>
          {b.stay === 'ongoing' ? t.ongoing : t.upcoming}
        </Badge>
        {payment ? (
          <Badge status={payment.status === 'paid' || payment.status === 'declared' ? 'published' : 'draft'}>
            {t.payment[payment.status] || payment.status}
          </Badge>
        ) : null}
      </span>
    );
  };
  const card = (b: Trip, actions: ComponentChildren[], extra: { next?: boolean; note?: string; key?: string } = {}) => (
    <StayCard
      key={extra.key ?? b.id}
      class={`card${extra.next ? ' next' : ''}`}
      data-booking={b.id}
      title={titleOf(b.listingId)}
      place={reads.places.get(b.listingId)?.city}
      stay={t.stay(day(b.checkIn), day(b.checkOut), b.guests)}
    >
      <div class="row">
        <strong>{kit.money(b.total, b.currency)}</strong>
        {badge(b)}
      </div>
      {extra.note ? <p>{extra.note}</p> : null}
      {actions.length ? <div class="row">{actions}</div> : null}
    </StayCard>
  );

  const nextActions = next
    ? [
        open(next),
        next.status === 'confirmed'
          ? button('instructions', t.instructions, () => about(t.ask.instructions, next))
          : null,
        next.status === 'confirmed' ? button('write', t.write, () => about(t.ask.write, next)) : null,
      ].filter(Boolean)
    : [];
  const { favourites, unread } = reads;

  return (
    <>
      <h1>{t.title}</h1>
      <CountTiles
        label={t.counts}
        tiles={[
          { name: 'coming', count: String(coming.length), label: t.coming },
          { name: 'todo', count: String(todos.length), label: t.todo },
          { name: 'unread', count: typeof unread === 'number' ? String(unread) : '—', label: t.unread },
          {
            name: 'favourites',
            count: Array.isArray(favourites) ? String(favourites.length) : '—',
            label: t.favourites,
          },
        ]}
      />
      <h2>{t.next}</h2>
      {next ? (
        <ul class="cards" aria-label={t.next}>
          {card(next, nextActions, { next: true })}
        </ul>
      ) : (
        <p class="muted">{t.noNext}</p>
      )}
      <h2>{t.todo}</h2>
      {todos.length ? (
        <ul class="cards" aria-label={t.todo} id="todo">
          {todos.map((todo, index) =>
            card(todo.booking, [...todo.actions, open(todo.booking)], { note: todo.text, key: String(index) }),
          )}
        </ul>
      ) : (
        <p class="muted">{t.nothingToDo}</p>
      )}
      {todos.some(todo => todo.actions.length) ? <p class="muted">{t.approval}</p> : null}
      <h2>{t.coming}</h2>
      {others.length ? (
        <ul class="cards" aria-label={t.coming}>
          {others.map(b => card(b, [open(b)]))}
        </ul>
      ) : (
        <p class="muted">{t.noOtherComing}</p>
      )}
      <h2>{t.favourites}</h2>
      {favourites === undefined ? (
        <div class="skeleton" style="height: 60px" />
      ) : Array.isArray(favourites) && favourites.length ? (
        <ul class="cards" aria-label={t.favourites} id="favourites">
          {favourites.map(listing => (
            <StayCard
              key={listing.id}
              class="card"
              data-listing={listing.id}
              title={listing.title || t.place(listing.id)}
              place={listing.city}
            >
              {typeof listing.nightlyPrice === 'number' && listing.currency ? (
                <p>{t.perNight(kit.money(listing.nightlyPrice, listing.currency))}</p>
              ) : null}
              <div class="row">
                {button(
                  'listing',
                  t.open,
                  () => void ask(t.ask.listing(listing.title || ''), { listingId: listing.id }),
                )}
              </div>
            </StayCard>
          ))}
        </ul>
      ) : (
        <p class="muted">{favourites === null ? t.noFavourites : t.noFavourite}</p>
      )}
      <h2>{t.past}</h2>
      {past.length ? (
        <ul class="cards" aria-label={t.past} id="past">
          {past.map(b => (
            <StayCard
              key={b.id}
              class="card"
              data-booking={b.id}
              title={titleOf(b.listingId)}
              stay={t.stay(day(b.checkIn), day(b.checkOut), b.guests)}
            />
          ))}
        </ul>
      ) : (
        <p class="muted">{t.noPast}</p>
      )}
      <div class="row">{button('passport', t.passport, () => void ask(t.ask.passport))}</div>
      <Toolbar />
    </>
  );
}

akosteView<Answer, Words>({
  appName: 'akoste-traveller-dashboard',
  tool: 'show_traveller_dashboard',
  texts: TEXTS,
  argsOf: () => ({}),
  isAnswer: answer => answer && Array.isArray(answer.items),
  View: TravellerDashboard,
});
