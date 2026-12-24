import { useEffect } from 'preact/hooks';

import { akosteView, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';
import { ListingCard, type CardListing, type CardWords } from '@web/components/molecules/ListingCard';

/**
 * Akoste's search results, an MCP Apps view (ADR 135, ADR 232): the published accommodations show_search_results finds, as cards
 * (ListingCard), in the order the search states, with what was searched for. Presentation only: the search is the one every
 * channel runs; the view shows what it answered, runs it again only through the host (tools/call), and asks for a listing's preview
 * by sending the person's request in the conversation (ui/message), so that the model calls the tool, as for anything else.
 */
interface Words extends ViewTexts, CardWords {
  refreshed: string;
  title: string;
  found: (n: number) => string;
  none: string;
  byRating: string;
  byDefault: string;
  criteria: string;
  city: (city: string) => string;
  dates: (from: string, to: string) => string;
  guestsCriterion: (n: number) => string;
  maxPrice: (price: string) => string;
  pets: string;
  area: string;
  examples: string;
  asked: (title: string) => string;
  notAsked: string;
  ask: (title: string) => string;
  period: (from: string, to: string, nights: number) => string;
  windows: string;
  placeOf: (place: string) => string;
  places: string;
  placeFound: (label: string, n: number) => string;
  widenedKm: (label: string, km: number) => string;
  widenedArea: (label: string) => string;
  window: (from: string, to: string) => string;
  quoteWindow: (title: string, from: string, to: string) => string;
}

interface StayWindow {
  checkIn: string;
  checkOut: string;
  total?: number;
  currency?: string;
}

interface Found extends CardListing {
  place?: string;
  windows?: StayWindow[];
}

interface Answer {
  order?: string;
  listings: Found[];
  places?: { label: string; found?: number; widenedToKm?: number; widenedTo?: unknown }[];
}

const TEXTS: { fr: Words; en: Words } = {
  fr: {
    loading: 'Recherche des logements…',
    refreshing: 'Recherche…',
    refresh: 'Relancer la recherche',
    refreshed: 'Résultats actualisés.',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé cette recherche',
    failed: 'La recherche n’a pas abouti.',
    cancelled: 'La recherche a été annulée.',
    colon: ' : ',
    title: 'Logements',
    found: n => (n > 1 ? `${n} logements trouvés` : n === 1 ? '1 logement trouvé' : 'Aucun logement trouvé'),
    none: 'Aucun logement publié ne correspond à ces critères. Élargissez les dates, le budget ou la zone.',
    byRating: 'Les mieux notés d’abord',
    byDefault: 'Dans l’ordre de la recherche',
    criteria: 'Critères',
    city: city => city,
    dates: (from, to) => `du ${from} au ${to}`,
    guestsCriterion: n => `${n} voyageur${n > 1 ? 's' : ''}`,
    maxPrice: price => `jusqu’à ${price} la nuit`,
    pets: 'animaux acceptés',
    area: 'dans la zone de la carte',
    examples: 'annonces de démonstration',
    photoMissing: 'Photo indisponible',
    noCover: 'Pas encore de photo',
    coverOf: 'Photo de couverture',
    photoCount: n => `${n} photos`,
    exampleBadge: 'Démonstration, non réservable',
    verified: 'Vérifiée',
    onRequest: 'Sur demande',
    guests: n => `${n} voyageur${n > 1 ? 's' : ''}`,
    rating: (score, count) => `★ ${score} (${count})`,
    noRating: 'Pas encore d’avis',
    perNight: 'par nuit',
    about: 'environ',
    plusCleaning: fee => `+ ménage ${fee}`,
    open: 'Voir l’aperçu',
    asked: title => `Demande envoyée : aperçu de « ${title} ».`,
    notAsked: 'L’hôte de la conversation n’a pas transmis la demande.',
    ask: title => `Montre-moi l’aperçu de l’annonce « ${title} ».`,
    period: (from, to, nights) => `${nights} nuit${nights > 1 ? 's' : ''} entre le ${from} et le ${to}`,
    windows: 'Dates libres',
    placeOf: place => `Trouvé à ${place}`,
    places: 'Lieux',
    placeFound: (label, n) => `${label} : ${n} logement${n > 1 ? 's' : ''}`,
    widenedKm: (label, km) => `${label} : rien à proximité, recherche élargie à ${km} km`,
    widenedArea: label => `${label} : rien dans la zone, zone élargie`,
    window: (from, to) => `du ${from} au ${to}`,
    quoteWindow: (title, from, to) => `Fais-moi un devis pour « ${title} » du ${from} au ${to}.`,
  },
  en: {
    loading: 'Searching for accommodations…',
    refreshing: 'Searching…',
    refresh: 'Search again',
    refreshed: 'Results refreshed.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused this search',
    failed: 'The search did not complete.',
    cancelled: 'The search was cancelled.',
    colon: ': ',
    title: 'Accommodations',
    found: n => (n > 1 ? `${n} accommodations found` : n === 1 ? '1 accommodation found' : 'No accommodation found'),
    none: 'No published accommodation matches these criteria. Widen the dates, the budget or the area.',
    byRating: 'Best rated first',
    byDefault: 'In the order of the search',
    criteria: 'Criteria',
    city: city => city,
    dates: (from, to) => `${from} to ${to}`,
    guestsCriterion: n => `${n} guest${n > 1 ? 's' : ''}`,
    maxPrice: price => `up to ${price} a night`,
    pets: 'pets allowed',
    area: 'in the map area',
    examples: 'demo listings',
    photoMissing: 'Photo unavailable',
    noCover: 'No photo yet',
    coverOf: 'Cover photo',
    photoCount: n => `${n} photos`,
    exampleBadge: 'Demo, cannot be booked',
    verified: 'Verified',
    onRequest: 'On request',
    guests: n => `${n} guest${n > 1 ? 's' : ''}`,
    rating: (score, count) => `★ ${score} (${count})`,
    noRating: 'No reviews yet',
    perNight: 'per night',
    about: 'about',
    plusCleaning: fee => `+ cleaning ${fee}`,
    open: 'See the preview',
    asked: title => `Request sent: preview of “${title}”.`,
    notAsked: 'The conversation’s host did not pass the request on.',
    ask: title => `Show me the preview of the listing “${title}”.`,
    period: (from, to, nights) => `${nights} night${nights > 1 ? 's' : ''} between ${from} and ${to}`,
    windows: 'Free dates',
    placeOf: place => `Found in ${place}`,
    places: 'Places',
    placeFound: (label, n) => `${label}: ${n} accommodation${n > 1 ? 's' : ''}`,
    widenedKm: (label, km) => `${label}: nothing nearby, search widened to ${km} km`,
    widenedArea: label => `${label}: nothing in the area, area widened`,
    window: (from, to) => `${from} to ${to}`,
    quoteWindow: (title, from, to) => `Quote “${title}” from ${from} to ${to}.`,
  },
};

/** What was searched for, in words, from the tool's input: the view decides nothing about it. */
function criteria(input: Record<string, any>, t: Words, money: (minor: number, currency: string) => string) {
  const currency = typeof input.currency === 'string' && input.currency ? input.currency : null;
  return [
    typeof input.city === 'string' && input.city ? t.city(input.city) : null,
    input.south && input.north ? t.area : null,
    input.checkIn && input.checkOut ? t.dates(input.checkIn, input.checkOut) : null,
    input.from && input.to && input.nights ? t.period(input.from, input.to, Number(input.nights)) : null,
    input.guests ? t.guestsCriterion(Number(input.guests)) : null,
    input.maxPrice ? t.maxPrice(currency ? money(Number(input.maxPrice), currency) : String(input.maxPrice)) : null,
    input.pets === 'true' ? t.pets : null,
    input.example === 'only' ? t.examples : null,
  ].filter((text): text is string => Boolean(text));
}

function SearchResults({ data: found, kit, refreshed }: ViewProps<Answer, Words>) {
  const { t, money } = kit;
  const listings = Array.isArray(found.listings) ? found.listings : [];
  const asked = criteria(kit.input, t, money);
  // A search of several places (search_places) says what each found, and how far it was widened when it found nothing.
  const places = Array.isArray(found.places)
    ? found.places.map(place =>
        place.widenedToKm
          ? t.widenedKm(place.label, place.widenedToKm)
          : place.widenedTo
            ? t.widenedArea(place.label)
            : t.placeFound(place.label, Number(place.found) || 0),
      )
    : [];
  const open = async (listing: CardListing) => {
    kit.status(
      (await kit.message(t.ask(listing.title), { listingId: listing.id })) ? t.asked(listing.title) : t.notAsked,
    );
  };
  const quote = async (listing: Found, window: StayWindow) => {
    const sent = await kit.message(t.quoteWindow(listing.title, window.checkIn, window.checkOut), {
      listingId: listing.id,
      checkIn: window.checkIn,
      checkOut: window.checkOut,
    });
    kit.status(sent ? t.asked(listing.title) : t.notAsked);
  };
  useEffect(() => {
    if (refreshed) kit.status(t.refreshed);
  }, [found]);
  return (
    <>
      <h1>{t.title}</h1>
      <div class="row">
        <span class="muted">{t.found(listings.length)}</span>
        {listings.length > 1 ? <span class="muted">{found.order === 'rating' ? t.byRating : t.byDefault}</span> : null}
      </div>
      {asked.length ? (
        <ul class="criteria" aria-label={t.criteria}>
          {asked.map(text => (
            <li>{text}</li>
          ))}
        </ul>
      ) : null}
      {places.length ? (
        <ul class="criteria" aria-label={t.places}>
          {places.map(text => (
            <li>{text}</li>
          ))}
        </ul>
      ) : null}
      {listings.length ? (
        <ol class="cards" aria-label={t.found(listings.length)}>
          {listings.map((listing, index) => (
            <li key={`${index}:${listing.id}`}>
              <ListingCard
                listing={listing}
                words={t}
                money={money}
                score={kit.score}
                onOpen={listing => void open(listing)}
                eager={index < 4}
                onLoaded={kit.resized}
              />
              {typeof listing.place === 'string' ? <p class="muted">{t.placeOf(listing.place)}</p> : null}
              {/* A flexible search (search_flexible_dates) answers, for each listing, the stays that fit: each a quote to ask for. */}
              {Array.isArray(listing.windows) && listing.windows.length ? (
                <ul class="criteria" aria-label={t.windows}>
                  {listing.windows.map(window => (
                    <li>
                      <button type="button" onClick={() => void quote(listing, window)}>
                        {window.total !== undefined && window.currency
                          ? `${t.window(window.checkIn, window.checkOut)} · ${money(window.total, window.currency)}`
                          : t.window(window.checkIn, window.checkOut)}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <p class="notice warn" role="status">
          {t.none}
        </p>
      )}
      <Toolbar />
    </>
  );
}

akosteView<Answer, Words>({
  appName: 'akoste-search-results',
  // The same search again, by the tool that answered it: a flexible one has a period and a number of nights.
  tool: (_found, input) =>
    input && input.nights
      ? 'search_flexible_dates'
      : input && Array.isArray(input.places)
        ? 'search_places'
        : 'show_search_results',
  texts: TEXTS,
  // The same search again: the criteria the model gave, as it gave them.
  argsOf: (_found, input) => ({ ...input }),
  isAnswer: found => found && Array.isArray(found.listings),
  View: SearchResults,
});
