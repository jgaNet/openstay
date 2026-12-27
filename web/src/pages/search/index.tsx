import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { SearchForm, type SearchFormCopy } from '@web/components/organisms/SearchForm';
import { SearchResults, type SearchResultsCopy } from '@web/components/organisms/SearchResults';
import { lang } from '@web/lib/akoste';
import { addressOf, AREA, asked, JOURNEYS, LIST, regionOf, wrong, type Area, type Query } from '@web/lib/searchQuery';
import { useSearch } from '@web/stores/search';

import { search } from './search';

const RADII_FR: [string, string][] = [['', 'Sans élargir'], ['20', '20 km'], ['50', '50 km'], ['100', '100 km'], ['driving-30', '30 min en voiture'], ['driving-60', '1 h en voiture'], ['transit-60', '1 h en train'], ['transit-120', '2 h en train'], ['cycling-30', '30 min à vélo'], ['walking-15', '15 min à pied']]; // prettier-ignore
const RADII_EN: [string, string][] = [['', 'No wider'], ['20', '20 km'], ['50', '50 km'], ['100', '100 km'], ['driving-30', '30 min by car'], ['driving-60', '1 h by car'], ['transit-60', '1 h by train'], ['transit-120', '2 h by train'], ['cycling-30', '30 min by bike'], ['walking-15', '15 min on foot']]; // prettier-ignore

type SummaryCopy = { edit: string; anyDates: string; guests: [string, string]; nights: string };

const COPY: Record<
  'fr' | 'en',
  { title: string; lede: string; form: SearchFormCopy; results: SearchResultsCopy; summary: SummaryCopy }
> = {
  fr: {
    title: 'Rechercher un séjour',
    lede: "Les logements et les chambres d'hôtel libres pour votre séjour, avec le prix total : nuits, ménage et taxe de séjour compris, 0 % de commission.",
    form: {
      destination: 'Destination',
      placeholder: 'Une ville ou plusieurs : Lyon, Annecy',
      suggested: 'Lieux proposés',
      around: 'Autour',
      radii: RADII_FR,
      checkIn: 'Arrivée',
      checkOut: 'Départ',
      from: 'Entre le',
      to: 'Et le',
      nights: 'Nuits',
      guests: 'Voyageurs',
      submit: 'Rechercher',
      flexible: 'Mes dates sont flexibles',
      filters: 'Filtres',
      maxPrice: 'Prix maximum par nuit (€)',
      minRating: 'Note minimale',
      ratings: [
        ['', 'Toutes'],
        ['4', '4 et plus'],
        ['4.5', '4,5 et plus'],
      ],
      writtenIn: "Langue de l'annonce",
      languages: [['', 'Toutes'], ['fr', 'Français'], ['en', 'Anglais'], ['es', 'Espagnol'], ['de', 'Allemand'], ['it', 'Italien'], ['pt', 'Portugais'], ['nl', 'Néerlandais']], // prettier-ignore
      quick: [['pets', 'Animaux acceptés'], ['free', 'Accueil gratuit seulement'], ['instant', 'Réservation instantanée'], ['flexibleCancellation', 'Annulation flexible'], ['verified', 'Annonces vérifiées'], ['deals', 'Bonnes affaires']], // prettier-ignore
      amenities: 'Équipements',
      amenityList: [['wifi', 'Wi-Fi'], ['kitchen', 'Cuisine'], ['parking', 'Parking'], ['washer', 'Lave-linge'], ['air-conditioning', 'Climatisation'], ['heating', 'Chauffage'], ['pool', 'Piscine'], ['garden', 'Jardin'], ['workspace', 'Espace de travail']], // prettier-ignore
      setting: 'Cadre',
      settingList: [['seaside', 'Bord de mer'], ['mountains', 'Montagne'], ['countryside', 'Campagne'], ['city-centre', 'Centre-ville'], ['lakeside', 'Bord de lac'], ['sea-view', 'Vue sur mer'], ['ski-slopes-nearby', 'Pistes de ski à proximité'], ['unusual', 'Insolite']], // prettier-ignore
    },
    results: {
      type: 'Type',
      kinds: [
        ['all', 'Logements et hôtels'],
        ['homes', 'Logements'],
        ['hotels', "Chambres d'hôtel"],
      ],
      sortBy: 'Trier par',
      sorts: [['default', 'Pertinence'], ['rating', 'Mieux notés'], ['price', 'Prix le plus bas'], ['distance', 'Plus proches']], // prettier-ignore
      areaNote: 'Recherche dans la zone de la carte.',
      backToCity: 'Revenir à la ville',
      results: 'Résultats',
    },
    summary: {
      edit: 'Modifier',
      anyDates: 'Dates libres',
      guests: ['voyageur', 'voyageurs'],
      nights: 'nuits',
    },
  },
  en: {
    title: 'Search for a stay',
    lede: 'The homes and hotel rooms free for your stay, with the total price: nights, cleaning and tourist tax included, 0% commission.',
    form: {
      destination: 'Destination',
      placeholder: 'One town or several: Lyon, Annecy',
      suggested: 'Suggested places',
      around: 'Around',
      radii: RADII_EN,
      checkIn: 'Check-in',
      checkOut: 'Check-out',
      from: 'Between',
      to: 'And',
      nights: 'Nights',
      guests: 'Guests',
      submit: 'Search',
      flexible: 'My dates are flexible',
      filters: 'Filters',
      maxPrice: 'Maximum price per night (€)',
      minRating: 'Minimum rating',
      ratings: [
        ['', 'Any'],
        ['4', '4 and up'],
        ['4.5', '4.5 and up'],
      ],
      writtenIn: 'Listing language',
      languages: [['', 'Any'], ['fr', 'French'], ['en', 'English'], ['es', 'Spanish'], ['de', 'German'], ['it', 'Italian'], ['pt', 'Portuguese'], ['nl', 'Dutch']], // prettier-ignore
      quick: [['pets', 'Pets allowed'], ['free', 'Free hosting only'], ['instant', 'Instant booking'], ['flexibleCancellation', 'Flexible cancellation'], ['verified', 'Verified listings'], ['deals', 'Deals']], // prettier-ignore
      amenities: 'Amenities',
      amenityList: [['wifi', 'Wi-Fi'], ['kitchen', 'Kitchen'], ['parking', 'Parking'], ['washer', 'Washing machine'], ['air-conditioning', 'Air conditioning'], ['heating', 'Heating'], ['pool', 'Pool'], ['garden', 'Garden'], ['workspace', 'Workspace']], // prettier-ignore
      setting: 'Setting',
      settingList: [['seaside', 'Seaside'], ['mountains', 'Mountains'], ['countryside', 'Countryside'], ['city-centre', 'City centre'], ['lakeside', 'Lakeside'], ['sea-view', 'Sea view'], ['ski-slopes-nearby', 'Near ski slopes'], ['unusual', 'Unusual']], // prettier-ignore
    },
    results: {
      type: 'Type',
      kinds: [
        ['all', 'Homes and hotels'],
        ['homes', 'Homes'],
        ['hotels', 'Hotel rooms'],
      ],
      sortBy: 'Sort by',
      sorts: [['default', 'Relevance'], ['rating', 'Top rated'], ['price', 'Lowest price'], ['distance', 'Nearest']], // prettier-ignore
      areaNote: 'Searching the area of the map.',
      backToCity: 'Back to the city',
      results: 'Results',
    },
    summary: {
      edit: 'Change',
      anyDates: 'Any dates',
      guests: ['guest', 'guests'],
      nights: 'nights',
    },
  },
};

type Fields = Record<string, any> & HTMLFormControlsCollection;

/** What is asked, written in the form's fields (the site's former search.js's `show`). */
function showIn(form: HTMLFormElement, q: Query) {
  const F = form.elements as Fields;
  F.city.value = q.city || q.region || '';
  F.checkIn.value = q.checkIn;
  F.checkOut.value = q.checkOut;
  F.guests.value = String(q.guests);
  F.maxPrice.value = q.maxPrice;
  F.pets.checked = q.pets;
  F.free.checked = q.free;
  F.instant.checked = q.instant;
  F.flexibleCancellation.checked = q.flexibleCancellation;
  F.verified.checked = q.verified;
  F.minRating.value = q.minRating;
  F.deals.checked = q.deals;
  F.writtenIn.value = q.writtenIn;
  for (const k of LIST)
    for (const box of form.querySelectorAll<HTMLInputElement>(`input[name="${k}"]`))
      box.checked = q[k].includes(box.value);
  F.kind.value = q.kind;
  F.sort.value = q.sort;
  F.radius.value = q.travel || q.radius;
  F.flexible.checked = q.flexible;
  F.from.value = q.from;
  F.to.value = q.to;
  F.nights.value = q.nights ? String(q.nights) : '';
}

/** What the form asks (the site's former search.js's `read`), the map's area when the map was moved. */
function readFrom(form: HTMLFormElement, area: Area | null = null): Query {
  const F = form.elements as Fields;
  const checked = (k: string) =>
    [...form.querySelectorAll<HTMLInputElement>(`input[name="${k}"]:checked`)].map(b => b.value);
  // A region typed or kept in the destination is its area, unless the map was moved to another one.
  const named = regionOf(F.city.value);
  const region = named && (!area || AREA.every(k => area[k] === named.area[k])) ? named : null;
  const flexible = F.flexible.checked;
  return {
    city: named ? '' : F.city.value.trim(),
    region: region ? region.region : null,
    area: region ? region.area : area,
    checkIn: F.checkIn.value,
    checkOut: F.checkOut.value,
    guests: Math.max(1, Number.parseInt(F.guests.value, 10) || 1),
    maxPrice: F.maxPrice.value.trim().replace(',', '.'),
    pets: F.pets.checked,
    free: F.free.checked,
    instant: F.instant.checked,
    flexibleCancellation: F.flexibleCancellation.checked,
    verified: F.verified.checked,
    minRating: F.minRating.value,
    deals: F.deals.checked,
    writtenIn: F.writtenIn.value,
    // The event venues are asked from the address (the home page's « Trouver un lieu »), and kept while the search changes.
    venues: asked().venues,
    amenities: checked('amenities'),
    settings: checked('settings'),
    kind: F.kind.value,
    sort: F.sort.value,
    radius: area || region || JOURNEYS.includes(F.radius.value) ? '' : F.radius.value,
    travel: area || region || !JOURNEYS.includes(F.radius.value) ? '' : F.radius.value,
    flexible,
    from: flexible ? F.from.value : '',
    to: flexible ? F.to.value : '',
    nights: flexible ? Number.parseInt(F.nights.value, 10) || 0 : 0,
    ...(flexible ? { checkIn: '', checkOut: '' } : {}),
  };
}

/** What was asked, in one line: the place, the days (or the period and its nights), the guests. */
function summaryOf(q: Query, C: SummaryCopy): string {
  const locale = lang() === 'fr' ? 'fr-FR' : 'en-GB';
  const day = (iso: string) =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const days =
    q.checkIn && q.checkOut
      ? `${day(q.checkIn)} – ${day(q.checkOut)}`
      : q.flexible && q.from && q.to
        ? `${day(q.from)} – ${day(q.to)}${q.nights ? `, ${q.nights} ${C.nights}` : ''}`
        : C.anyDates;
  return [q.city || q.region || '', days, `${q.guests} ${C.guests[q.guests > 1 ? 1 : 0]}`].filter(Boolean).join(' · ');
}

/**
 * The search page (the site's former search.js): the homes and the hotels' rooms of a place, for a stay, read from the API, on cards and on a
 * map. What is asked is the page's address, so a search can be shared, kept and gone back to; the form shows it, and the store
 * holds what was found. On a phone, once something was searched, the form folds into one line that says what was asked
 * (`#search-summary`), so that the results come first; touching it opens the form again.
 */
export default function SearchPage() {
  const copy = COPY[lang()];
  const form = useRef<HTMLFormElement>(null);
  // The first search is asked as the page is drawn, as the site did: what the page says at once is drawn with it.
  useState(() => {
    const q = asked();
    useSearch.getState().showQuery(q);
    void search(q);
    return null;
  });
  const shown = useSearch(state => state.shown);
  const query = useSearch(state => state.query);
  const showQuery = useSearch(state => state.showQuery);
  const say = useSearch(state => state.say);
  const [editing, setEditing] = useState(false);
  const searched = Boolean(query && (query.city || query.region));

  const read = (area: Area | null = null) => readFrom(form.current as HTMLFormElement, area);
  const go = (q: Query, replace = false) => {
    const to = addressOf(q);
    if (replace) history.replaceState(null, '', to);
    else history.pushState(null, '', to);
    showQuery(q);
    return search(q);
  };

  // The days asked start today, once; then the form shows what is asked, each time it is asked.
  const started = useRef(false);
  useLayoutEffect(() => {
    if (!form.current) return;
    if (!started.current) {
      started.current = true;
      const F = form.current.elements as Fields;
      const today = new Date().toISOString().slice(0, 10);
      F.checkIn.min = today;
      F.checkOut.min = today;
      F.from.min = today;
      F.to.min = today;
    }
    if (query) showIn(form.current, query);
  }, [shown]);

  useEffect(() => {
    const back = () => {
      const q = asked();
      showQuery(q);
      void search(q);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  const submit = () => {
    const F = (form.current as HTMLFormElement).elements as Fields;
    const q = read();
    const why = wrong(q);
    if (why) {
      say(why, 'error');
      (!q.city
        ? F.city
        : q.flexible
          ? q.from
            ? q.to
              ? F.nights
              : F.to
            : F.from
          : q.checkIn
            ? F.checkOut
            : F.checkIn
      ).focus();
      return;
    }
    setEditing(false);
    go(q);
  };
  const onDay = (name: 'checkIn' | 'from') => {
    const F = (form.current as HTMLFormElement).elements as Fields;
    const other = name === 'checkIn' ? F.checkOut : F.to;
    if (F[name].value) other.min = F[name].value;
  };

  return (
    <>
      <h1>{copy.title}</h1>
      <p class="lede">{copy.lede}</p>
      <div class={`search-box${searched && !editing ? ' folded' : ''}`}>
        {searched && query && (
          <button
            type="button"
            class="search-summary"
            id="search-summary"
            aria-expanded={editing ? 'true' : 'false'}
            aria-controls="search-form"
            onClick={() => setEditing(!editing)}
          >
            <span class="what">{summaryOf(query, copy.summary)}</span>
            <span class="edit">{copy.summary.edit}</span>
          </button>
        )}
        <SearchForm copy={copy.form} form={form} onSubmit={submit} onDay={onDay} />
      </div>

      <SearchResults
        copy={copy.results}
        onOrder={() => go({ ...read(asked().area) }, true)}
        onClearArea={() => go(read(null))}
        onArea={area => go({ ...read(area), city: query ? query.city : '' })}
      />
    </>
  );
}
