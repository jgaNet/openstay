import { useEffect, useMemo, useState } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useSession } from '@web/stores/session';

type Stay = {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  elsewhere: boolean;
  status: string;
  guests?: number | null;
  guestName?: string | null;
  guestErased?: boolean;
  channel?: string | null;
  contact?: { email: string };
  total?: number;
  currency?: string;
  expiresAt?: string;
};
type Night = 'booked' | 'waiting' | 'elsewhere' | 'blocked' | 'free';
type Coming = { nights: string[]; listings: { listingId: string; title: string; nights: Night[] }[] };
type Day = { day: string; arrivals: Stay[]; departures: Stay[]; staying: Stay[]; requests: Stay[]; coming?: Coming };
type Listing = {
  id: string;
  title: string;
  city: string;
  status: string;
  nightlyPrice: number;
  free?: boolean;
  currency: string;
};
type Booked = { listingId: string; checkIn: string; status: string; elsewhere?: boolean };
type Earned = { month: string; currency: string; charged: number; fees: number; refunded: number; paidOut: number };

type Read =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'notAHost' }
  | {
      kind: 'read';
      day: Day;
      titles: Map<string, string>;
      unread: number;
      earned: Earned[];
      listings: Listing[];
      /** The next arrival at each listing, from tonight on: a booking confirmed here or a stay taken elsewhere. */
      next: Map<string, string>;
    };

const COPY = {
  fr: {
    title: 'Aujourd’hui',
    titleOn: (day: string) => `Aujourd’hui, ${day}`,
    attention: (n: number) =>
      n === 0 ? 'Rien ne demande votre attention' : n === 1 ? '1 chose demande votre attention' : `${n} choses demandent votre attention`, // prettier-ignore
    loading: 'Votre journée se charge…',
    failed: 'Votre journée n’a pas pu être lue. Réessayez dans un instant.',
    notAHost: 'Votre compte n’a pas le rôle hôte.',
    becomeHost: 'Devenir hôte',
    todo: 'À faire',
    nothingToDo: 'Rien à faire : aucune demande en attente, aucun message non lu.',
    request: 'Demande',
    messages: 'Messages',
    unread: (n: number) => (n === 1 ? '1 conversation non lue' : `${n} conversations non lues`),
    unreadHint: 'Les voyageurs attendent votre réponse.',
    reply: 'Répondre',
    answer: 'Répondre',
    lapses: (at: string) => `répondre avant le ${at}`,
    moves: 'Arrivées et départs',
    noMoves: 'Personne n’arrive ni ne part aujourd’hui, et aucun séjour n’est en cours.',
    arrival: 'Arrivée',
    departure: 'Départ',
    staying: 'En séjour',
    until: (day: string) => `jusqu’au ${day}`,
    guests: (n: number) => (n === 1 ? '1 voyageur' : `${n} voyageurs`),
    elsewhere: 'réservé ailleurs',
    erased: 'Nom effacé',
    aListing: 'Une annonce',
    all: 'Toutes les réservations',
    earnings: (month: string) => `Revenus de ${month}`,
    noEarnings: 'Rien d’encaissé ce mois-ci.',
    charged: 'Encaissé',
    paidOut: 'Reversé',
    noCommission: 'Akoste ne prend aucune commission.',
    allEarnings: 'Mes reversements',
    listings: 'Mes annonces',
    search: 'Chercher',
    searchHint: 'Nom ou ville',
    city: 'Ville',
    allCities: (n: number) => `Toutes (${n})`,
    status: 'Statut',
    allStatuses: 'Toutes',
    statuses: { published: 'Publiée', draft: 'À compléter', suspended: 'Suspendue', archived: 'Archivée' } as Record<
      string,
      string
    >,
    listingCol: 'Annonce',
    nextArrival: 'Prochaine arrivée',
    price: 'Prix la nuit',
    free: 'Gratuit',
    manage: 'Gérer',
    manageOf: (title: string) => `Gérer ${title}`,
    noMatch: 'Aucune annonce ne correspond.',
    seeAll: (n: number) => (n === 1 ? 'Voir l’annonce' : `Voir les ${n} annonces`),
    coming: 'Les 14 prochains jours',
    comingAll: 'Toutes les réservations',
    comingRegion: 'Les 14 prochains jours, par annonce',
    comingListing: 'Annonce',
    noListings: 'Aucune annonce pour l’instant.',
    night: {
      booked: 'Réservé et payé',
      waiting: 'En attente (demande ou paiement)',
      elsewhere: 'Pris ailleurs',
      blocked: 'Bloqué',
      free: 'Libre',
    } as Record<Night, string>,
  },
  en: {
    title: 'Today',
    titleOn: (day: string) => `Today, ${day}`,
    attention: (n: number) =>
      n === 0 ? 'Nothing needs your attention' : n === 1 ? '1 thing needs your attention' : `${n} things need your attention`, // prettier-ignore
    loading: 'Your day is loading…',
    failed: 'Your day could not be read. Try again in a moment.',
    notAHost: 'Your account does not have the host role.',
    becomeHost: 'Become a host',
    todo: 'To do',
    nothingToDo: 'Nothing to do: no request waiting, no unread message.',
    request: 'Request',
    messages: 'Messages',
    unread: (n: number) => (n === 1 ? '1 unread conversation' : `${n} unread conversations`),
    unreadHint: 'Travellers are waiting for your answer.',
    reply: 'Reply',
    answer: 'Answer',
    lapses: (at: string) => `answer before ${at}`,
    moves: 'Arrivals and departures',
    noMoves: 'Nobody arrives or leaves today, and no stay is under way.',
    arrival: 'Arrival',
    departure: 'Departure',
    staying: 'Staying',
    until: (day: string) => `until ${day}`,
    guests: (n: number) => (n === 1 ? '1 guest' : `${n} guests`),
    elsewhere: 'booked elsewhere',
    erased: 'Name erased',
    aListing: 'A listing',
    all: 'All bookings',
    earnings: (month: string) => `${month} earnings`,
    noEarnings: 'Nothing charged this month.',
    charged: 'Charged',
    paidOut: 'Paid out',
    noCommission: 'Akoste takes no commission.',
    allEarnings: 'My payouts',
    listings: 'My listings',
    search: 'Search',
    searchHint: 'Name or city',
    city: 'City',
    allCities: (n: number) => `All (${n})`,
    status: 'Status',
    allStatuses: 'All',
    statuses: { published: 'Published', draft: 'To complete', suspended: 'Suspended', archived: 'Archived' } as Record<
      string,
      string
    >,
    listingCol: 'Listing',
    nextArrival: 'Next arrival',
    price: 'Nightly price',
    free: 'Free',
    manage: 'Manage',
    manageOf: (title: string) => `Manage ${title}`,
    noMatch: 'No listing matches.',
    seeAll: (n: number) => (n === 1 ? 'See the listing' : `See the ${n} listings`),
    coming: 'The next 14 days',
    comingAll: 'All bookings',
    comingRegion: 'The next 14 days, by listing',
    comingListing: 'Listing',
    noListings: 'No listing yet.',
    night: {
      booked: 'Booked and paid',
      waiting: 'Waiting (request or payment)',
      elsewhere: 'Taken elsewhere',
      blocked: 'Blocked',
      free: 'Free',
    } as Record<Night, string>,
  },
};
type Copy = (typeof COPY)['fr'];

const CHANNELS: Record<'fr' | 'en', Record<string, string>> = {
  fr: {
    airbnb: 'Airbnb',
    bookingCom: 'Booking.com',
    vrbo: 'Vrbo',
    phone: 'Téléphone',
    direct: 'Direct',
    other: 'Autre',
  },
  en: { airbnb: 'Airbnb', bookingCom: 'Booking.com', vrbo: 'Vrbo', phone: 'Phone', direct: 'Direct', other: 'Other' },
};

/** A day, `YYYY-MM-DD`, as the page's language writes it, in UTC: the day Akoste answered, never the browser's. */
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const dayLabel = (day: string, locale: string) =>
  utc(day).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const shortDay = (day: string, locale: string) =>
  utc(day).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthLabel = (day: string, locale: string) =>
  utc(day).toLocaleDateString(locale, { month: 'long', timeZone: 'UTC' });
const moment = (at: string, locale: string) =>
  new Date(at).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const NIGHTS: Night[] = ['booked', 'waiting', 'elsewhere', 'blocked', 'free'];

/** The coming fourteen nights of each listing, a row a listing, a column a night, each cell coloured by what the night is. */
function ComingDays({ coming, copy, locale, keep }: { coming: Coming; copy: Copy; locale: string; keep: string }) {
  const head = (night: string) => {
    const at = utc(night);
    return {
      day: at.toLocaleDateString(locale, { weekday: 'narrow', timeZone: 'UTC' }) + ' ' + at.getUTCDate(),
      long: at.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }),
    };
  };
  return (
    <section class="today-card" id="coming" aria-labelledby="coming-title">
      <div class="today-card-head">
        <h2 id="coming-title">{copy.coming}</h2>
        <a href={`../../host-bookings/${keep}`} data-nav-keep>
          {copy.comingAll} →
        </a>
      </div>
      {coming.listings.length === 0 ? (
        <p class="today-none">{copy.noListings}</p>
      ) : (
        <div class="today-coming" role="region" aria-label={copy.comingRegion} tabindex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col" class="sr-only-cell">
                  <span class="sr-only">{copy.comingListing}</span>
                </th>
                {coming.nights.map(night => {
                  const { day, long } = head(night);
                  return (
                    <th key={night} scope="col">
                      <abbr title={long}>{day}</abbr>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {coming.listings.map(listing => (
                <tr key={listing.listingId} data-listing={listing.listingId}>
                  <th scope="row">{listing.title}</th>
                  {listing.nights.map((night, n) => (
                    <td key={coming.nights[n]} data-night={night}>
                      <span class="sr-only">{copy.night[night]}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ul class="today-legend" aria-hidden="true">
        {NIGHTS.map(night => (
          <li key={night}>
            <span class="today-swatch" data-night={night} />
            {copy.night[night]}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** How many listings the day shows before « see them all ». */
const LISTINGS_SHOWN = 8;

/** The host's listings, searched by name or city, filtered by city and status, each with its next arrival and its nightly price. */
function MyListings({
  listings,
  next,
  copy,
  locale,
  keep,
}: {
  listings: Listing[];
  next: Map<string, string>;
  copy: Copy;
  locale: string;
  keep: string;
}) {
  const [query, setQuery] = useState('');
  const [city, setCity] = useState('');
  const [status, setStatus] = useState('');
  const cities = useMemo(
    () => [...new Set(listings.map(l => l.city).filter(Boolean))].sort((a, b) => a.localeCompare(b, locale)),
    [listings, locale],
  );
  const statuses = ['published', 'draft', 'suspended', 'archived'].filter(st => listings.some(l => l.status === st));
  const needle = query.trim().toLocaleLowerCase(locale);
  const shown = listings.filter(
    l =>
      (status ? l.status === status : l.status !== 'archived') &&
      (!city || l.city === city) &&
      (!needle || `${l.title} ${l.city}`.toLocaleLowerCase(locale).includes(needle)),
  );
  return (
    <section class="today-card" id="listings" aria-labelledby="listings-title">
      <div class="today-card-head today-listings-head">
        <h2 id="listings-title">
          {copy.listings} <span class="today-count">{listings.length}</span>
        </h2>
        <div class="today-filters">
          <div class="field">
            <label for="listing-search">{copy.search}</label>
            <input
              id="listing-search"
              type="search"
              placeholder={copy.searchHint}
              value={query}
              onInput={e => setQuery(e.currentTarget.value)}
            />
          </div>
          <div class="field">
            <label for="listing-city">{copy.city}</label>
            <select id="listing-city" value={city} onChange={e => setCity(e.currentTarget.value)}>
              <option value="">{copy.allCities(cities.length)}</option>
              {cities.map(c => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div class="field">
            <label for="listing-status">{copy.status}</label>
            <select id="listing-status" value={status} onChange={e => setStatus(e.currentTarget.value)}>
              <option value="">{copy.allStatuses}</option>
              {statuses.map(st => (
                <option key={st} value={st}>
                  {copy.statuses[st] ?? st}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
      {shown.length === 0 ? (
        <p class="today-none">{copy.noMatch}</p>
      ) : (
        <div class="today-table" role="region" aria-label={copy.listings} tabindex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">{copy.listingCol}</th>
                <th scope="col">{copy.status}</th>
                <th scope="col">{copy.nextArrival}</th>
                <th scope="col" class="num">
                  {copy.price}
                </th>
                <th scope="col">
                  <span class="sr-only">{copy.manage}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, LISTINGS_SHOWN).map(l => (
                <tr key={l.id} data-listing={l.id}>
                  <th scope="row">
                    <strong>{l.title}</strong>
                    <span>{l.city}</span>
                  </th>
                  <td>
                    <span class="today-status" data-status={l.status}>
                      {copy.statuses[l.status] ?? l.status}
                    </span>
                  </td>
                  <td>
                    {next.has(l.id)
                      ? utc(next.get(l.id)!).toLocaleDateString(locale, {
                          weekday: 'short',
                          day: 'numeric',
                          month: 'short',
                          timeZone: 'UTC',
                        })
                      : '—'}
                  </td>
                  <td class="num">{l.free ? copy.free : S().money(l.nightlyPrice, l.currency, locale)}</td>
                  <td class="num">
                    <a href={`../${keep}#${encodeURIComponent(l.id)}`} aria-label={copy.manageOf(l.title)}>
                      {copy.manage}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <a href={`../${keep}`} data-nav-keep>
        {copy.seeAll(listings.length)} →
      </a>
    </section>
  );
}

/** Who stays: the guests of a booking made on Akoste (and its contact once confirmed), the name the host gave a stay taken elsewhere. */
function who(stay: Stay, copy: Copy): string {
  const guests = stay.guests ? copy.guests(stay.guests) : null;
  if (!stay.elsewhere) return [guests, stay.contact?.email].filter(Boolean).join(' · ');
  const name = stay.guestErased ? copy.erased : stay.guestName;
  const channel = stay.channel ? (CHANNELS[lang()][stay.channel] ?? stay.channel) : null;
  return [name, guests, channel ? `${copy.elsewhere} (${channel})` : copy.elsewhere].filter(Boolean).join(' · ');
}

/** What the page shows while it reads the day: its cards, drawn as they will be, shimmering, and their words for a reader. */
function TodayLoading({ label }: { label: string }) {
  const card = (lines: string[]) => (
    <div class="today-card skeleton-card" aria-hidden="true">
      <span class="skeleton skeleton-line big" style={{ width: '36%' }} />
      {lines.map((width, i) => (
        <span key={i} class="skeleton skeleton-line" style={{ width }} />
      ))}
    </div>
  );
  return (
    <div class="today-layout" role="status">
      <span class="sr-only">{label}</span>
      <div class="today-main">
        {card(['86%', '72%', '80%', '64%'])}
        {card(['92%', '92%', '92%'])}
      </div>
      <div class="today-side">
        {card(['78%', '60%'])}
        {card(['70%', '54%'])}
      </div>
    </div>
  );
}

/**
 * The host's day (the host-today storm), the first page of the host's space: what is to do — the requests to answer (GET
 * /hosts/me/day, on Akoste's day) and the unread conversations (GET /conversations/unread) —, who arrives, leaves or is staying,
 * and what the month charged and paid out, per currency (GET /hosts/me/earnings), with the listings' titles (GET /listings/mine).
 */
export default function HostTodayPage() {
  const copy = COPY[lang()];
  const [read, setRead] = useState<Read>({ kind: 'loading' });
  useEffect(() => {
    const T = words();
    const { show } = useAlert.getState();
    if (!S().api) return void show('notice', T.prelaunch);
    const auth = S().token.get();
    const here = location.pathname + location.search + location.hash;
    const keep = S().keep;
    const login = '../../login/' + (keep ? keep + '&' : '?') + 'next=' + encodeURIComponent(here);
    if (!auth) return void (location.href = login);
    (async () => {
      const day = await S().call<Day>('/hosts/me/day', { auth });
      if (day.status === 401) return (useSession.getState().signOut(false), (location.href = login));
      if (day.status === 403) return setRead({ kind: 'notAHost' });
      if (day.status !== 200 || !day.data) return setRead({ kind: 'failed' });
      const year = day.data.day.slice(0, 4);
      // A year ahead, the widest range the bookings are read over (365 nights): the next arrival of each listing.
      const yearOn = new Date(Date.parse(`${day.data.day}T00:00:00Z`) + 365 * 86_400_000).toISOString().slice(0, 10);
      const [listings, unread, earnings, bookings] = await Promise.all([
        S().call<Listing[]>('/listings/mine', { auth }),
        S().call<{ total?: number }>('/conversations/unread', { auth }),
        S().call<Earned[]>('/hosts/me/earnings?year=' + year, { auth }),
        S().call<Booked[]>(`/hosts/me/bookings?from=${day.data.day}&to=${yearOn}`, { auth }),
      ]);
      const next = new Map<string, string>();
      for (const b of bookings.status === 200 && Array.isArray(bookings.data) ? bookings.data : []) {
        const arrives = b.elsewhere ? b.status === 'active' : b.status === 'confirmed';
        if (!arrives || b.checkIn < day.data.day) continue;
        const known = next.get(b.listingId);
        if (!known || b.checkIn < known) next.set(b.listingId, b.checkIn);
      }
      const mine = listings.status === 200 && Array.isArray(listings.data) ? listings.data : [];
      const month = day.data.day.slice(0, 7);
      setRead({
        kind: 'read',
        day: day.data,
        titles: new Map(mine.map(l => [l.id, l.title])),
        listings: mine,
        next,
        unread: unread.status === 200 && unread.data ? unread.data.total || 0 : 0,
        earned:
          earnings.status === 200 && Array.isArray(earnings.data)
            ? earnings.data.filter(e => e.month === month && (e.charged || e.paidOut))
            : [],
      });
    })().catch(() => {
      setRead({ kind: 'failed' });
      show('error', T.network);
    });
  }, []);

  const T = words();
  const keep = S().keep;
  const locale = T.locale;
  const title = (id: string) => (read.kind === 'read' ? read.titles.get(id) : undefined) ?? copy.aListing;
  const attention = read.kind === 'read' ? read.day.requests.length + (read.unread > 0 ? 1 : 0) : 0;
  const moves =
    read.kind === 'read'
      ? [
          ...read.day.arrivals.map(stay => ({ stay, kind: 'arrival' as const })),
          ...read.day.departures.map(stay => ({ stay, kind: 'departure' as const })),
          ...read.day.staying.map(stay => ({ stay, kind: 'staying' as const })),
        ]
      : [];
  return (
    <div class="account-col wide">
      <Alert />
      <section id="today" aria-busy={read.kind === 'loading'}>
        <div class="today-head">
          <h1>{read.kind === 'read' ? copy.titleOn(dayLabel(read.day.day, locale)) : copy.title}</h1>
          {read.kind === 'read' && <p class="today-attention">{copy.attention(attention)}</p>}
        </div>
        {read.kind === 'loading' && <TodayLoading label={copy.loading} />}
        {read.kind === 'failed' && <p class="today-none">{copy.failed}</p>}
        {read.kind === 'notAHost' && (
          <div class="empty">
            <p>{copy.notAHost}</p>
            <a class="pill-btn primary" href={`../../signup/${keep}${keep ? '&' : '?'}role=host`}>
              {copy.becomeHost}
            </a>
          </div>
        )}
        {read.kind === 'read' && (
          <div class="today-layout">
            <div class="today-main">
              <section class="today-card" id="todo" aria-labelledby="todo-title">
                <h2 id="todo-title">{copy.todo}</h2>
                {attention === 0 ? (
                  <p class="today-none">{copy.nothingToDo}</p>
                ) : (
                  <ul class="today-tasks">
                    {read.day.requests.map(request => (
                      <li key={request.id} class="today-task" data-request={request.id}>
                        <span class="today-tag" data-kind="request">
                          {copy.request}
                        </span>
                        <span class="today-task-text">
                          <strong>
                            {title(request.listingId)} · {shortDay(request.checkIn, locale)} →{' '}
                            {shortDay(request.checkOut, locale)}
                          </strong>
                          <span>
                            {[
                              request.guests ? copy.guests(request.guests) : null,
                              request.total !== undefined && request.currency
                                ? S().money(request.total, request.currency, locale)
                                : null,
                              request.expiresAt ? copy.lapses(moment(request.expiresAt, locale)) : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </span>
                        <a class="pill-btn primary" href={`../../request/${keep}#${encodeURIComponent(request.id)}`}>
                          {copy.answer}
                        </a>
                      </li>
                    ))}
                    {read.unread > 0 && (
                      <li class="today-task" id="unread">
                        <span class="today-tag" data-kind="messages">
                          {copy.messages}
                        </span>
                        <span class="today-task-text">
                          <strong>{copy.unread(read.unread)}</strong>
                          <span>{copy.unreadHint}</span>
                        </span>
                        <a class="pill-btn primary" href={`../../messages/${keep}`} data-nav-keep>
                          {copy.reply}
                        </a>
                      </li>
                    )}
                  </ul>
                )}
              </section>
              {read.day.coming && <ComingDays coming={read.day.coming} copy={copy} locale={locale} keep={keep} />}
            </div>
            <div class="today-side">
              <section class="today-card" id="moves" aria-labelledby="moves-title">
                <h2 id="moves-title">{copy.moves}</h2>
                {moves.length === 0 ? (
                  <p class="today-none">{copy.noMoves}</p>
                ) : (
                  <ul class="today-moves">
                    {moves.map(({ stay, kind }) => (
                      <li key={kind + stay.id} data-kind={kind}>
                        <span class="today-move-kind">{copy[kind]}</span>
                        <span class="today-move-text">
                          <strong>{title(stay.listingId)}</strong>
                          <span>
                            {[
                              who(stay, copy),
                              kind === 'departure' ? null : copy.until(shortDay(stay.checkOut, locale)),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <a href={`../../host-bookings/${keep}`} data-nav-keep>
                  {copy.all} →
                </a>
              </section>
              <section class="today-card" id="earnings" aria-labelledby="earnings-title">
                <h2 id="earnings-title">{copy.earnings(monthLabel(read.day.day, locale))}</h2>
                {read.earned.length === 0 ? (
                  <p class="today-none">{copy.noEarnings}</p>
                ) : (
                  <dl class="today-figures">
                    {read.earned.map(e => (
                      <div key={e.currency}>
                        <dt>{copy.charged}</dt>
                        <dd>{S().money(e.charged, e.currency, locale)}</dd>
                        <dt>{copy.paidOut}</dt>
                        <dd>{S().money(e.paidOut, e.currency, locale)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                <p class="today-note">{copy.noCommission}</p>
                <a href={`../payouts/${keep}`} data-nav-keep>
                  {copy.allEarnings} →
                </a>
              </section>
            </div>
          </div>
        )}
        {read.kind === 'read' && (
          <MyListings listings={read.listings} next={read.next} copy={copy} locale={locale} keep={keep} />
        )}
      </section>
    </div>
  );
}
