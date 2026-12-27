import { useEffect, useLayoutEffect, useState } from 'preact/hooks';

import { askExample, AskBox } from '@web/components/organisms/ask/AskBox';
import { AskThingsToDo } from '@web/components/organisms/home/AskThingsToDo';
import { AskTrip } from '@web/components/organisms/home/AskTrip';
import { ASK_TABS_COPY } from '@web/components/organisms/home/askTabsCopy';
import { HomeTabs } from '@web/components/organisms/home/HomeTabs';
import { SearchResults, type SearchResultsCopy } from '@web/components/organisms/SearchResults';
import { lang } from '@web/lib/akoste';
import { clauses, today, type AskWords, type Criteria } from '@web/lib/ask';
import { criteriaOf, queryOf, type AskMoreWords } from '@web/lib/askSearch';
import { ASK_EXAMPLES, ASK_MENU, ASK_WORDS } from '@web/lib/askWords';
import { addressOf, asked, wrong, type Area, type Query } from '@web/lib/searchQuery';
import { useAsk } from '@web/stores/ask';
import { useSearch } from '@web/stores/search';

import { search } from './search';

const RADII_FR: [string, string][] = [['', 'Sans élargir'], ['20', '20 km'], ['50', '50 km'], ['100', '100 km'], ['driving-30', '30 min en voiture'], ['driving-60', '1 h en voiture'], ['transit-60', '1 h en train'], ['transit-120', '2 h en train'], ['cycling-30', '30 min à vélo'], ['walking-15', '15 min à pied']]; // prettier-ignore
const RADII_EN: [string, string][] = [['', 'No wider'], ['20', '20 km'], ['50', '50 km'], ['100', '100 km'], ['driving-30', '30 min by car'], ['driving-60', '1 h by car'], ['transit-60', '1 h by train'], ['transit-120', '2 h by train'], ['cycling-30', '30 min by bike'], ['walking-15', '15 min on foot']]; // prettier-ignore

type SummaryCopy = {
  edit: string;
  collapse: string;
  anyDates: string;
  guests: [string, string];
  nights: string;
  details: [string, string];
};

const COPY: Record<
  'fr' | 'en',
  {
    title: string;
    lede: string;
    stay: string;
    more: AskMoreWords;
    results: SearchResultsCopy;
    summary: SummaryCopy;
  }
> = {
  fr: {
    title: 'Rechercher un séjour',
    lede: "Les logements et les chambres d'hôtel libres pour votre séjour, avec le prix total : nuits, ménage et taxe de séjour compris, 0 % de commission.",
    stay: 'Décrivez votre séjour',
    more: {
      inArea: 'dans la zone de la carte',
      journey: 'à {t} de {p}',
      between: 'entre le {a} et le {b}',
      or: 'ou',
      night: ['{n} nuit', '{n} nuits'],
      suggested: 'Lieux proposés',
      around: 'Autour',
      radii: RADII_FR,
      flexible: 'Mes dates sont flexibles',
      from: 'Entre le',
      to: 'Et le',
      nights: 'Nuits',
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
      collapse: 'Réduire',
      anyDates: 'Dates libres',
      guests: ['voyageur', 'voyageurs'],
      nights: 'nuits',
      details: ['{n} précision', '{n} précisions'],
    },
  },
  en: {
    title: 'Search for a stay',
    lede: 'The homes and hotel rooms free for your stay, with the total price: nights, cleaning and tourist tax included, 0% commission.',
    stay: 'Describe your stay',
    more: {
      inArea: 'in the area of the map',
      journey: 'within {t} of {p}',
      between: 'between {a} and {b}',
      or: 'or',
      night: ['{n} night', '{n} nights'],
      suggested: 'Suggested places',
      around: 'Around',
      radii: RADII_EN,
      flexible: 'My dates are flexible',
      from: 'Between',
      to: 'And',
      nights: 'Nights',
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
      collapse: 'Collapse',
      anyDates: 'Any dates',
      guests: ['guest', 'guests'],
      nights: 'nights',
      details: ['{n} detail', '{n} details'],
    },
  },
};

/** What was asked, in one line: the place, the days (or the period and its nights), the guests. */
function summaryOf(q: Query, C: SummaryCopy, inArea: string, clauses: number): string {
  const locale = lang() === 'fr' ? 'fr-FR' : 'en-GB';
  const day = (iso: string) =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const days =
    q.checkIn && q.checkOut
      ? `${day(q.checkIn)} – ${day(q.checkOut)}`
      : q.flexible && q.from && q.to
        ? `${day(q.from)} – ${day(q.to)}${q.nights ? `, ${q.nights} ${C.nights}` : ''}`
        : C.anyDates;
  const place = q.region || (q.area ? inArea.charAt(0).toUpperCase() + inArea.slice(1) : q.city);
  // The clauses the sentence says beyond its blanks, counted: the sentence itself says them when opened.
  const n = clauses + (q.maxPrice ? 1 : 0);
  const details = n ? C.details[n > 1 ? 1 : 0].replace('{n}', String(n)) : '';
  return [place, days, `${q.guests} ${C.guests[q.guests > 1 ? 1 : 0]}`, details].filter(Boolean).join(' · ');
}

const select = (name: string) => document.querySelector<HTMLSelectElement>(`.results-tools select[name="${name}"]`);

/**
 * The search page (the site's former search.js): the homes and the hotels' rooms of a place, for a stay, read from the API, on cards
 * and on a map. What is asked is the page's address, so a search can be shared, kept and gone back to. It is said by the home page's
 * sentence with blanks (ADR 236), filled from the address, so that the sentence is both what was searched and the way to change
 * it: a blank opens its editor, « Demander » searches again in place on Akoste or hands the sentence to an assistant, and every
 * filter is a clause of the sentence, added with « + préciser ». On a phone, once something was searched, the sentence folds
 * into one line that says what was asked (`#search-summary`), so that the results come first; touching it opens it again.
 */
export default function SearchPage() {
  const copy = COPY[lang()];
  const [words] = useState<AskWords>(() => ({ ...ASK_WORDS[lang()], more: copy.more }));
  const examples = ASK_EXAMPLES[lang()];
  // The first search is asked as the page is drawn, as the site did: what the page says at once is drawn with it.
  useState(() => {
    const q = asked();
    useAsk.getState().set(criteriaOf(q));
    useSearch.getState().showQuery(q);
    void search(q);
    return null;
  });
  const shown = useSearch(state => state.shown);
  const query = useSearch(state => state.query) as Query | null;
  const showQuery = useSearch(state => state.showQuery);
  const say = useSearch(state => state.say);
  const [editing, setEditing] = useState(false);
  const searched = Boolean(query && (query.city || query.region || query.area));

  /** A search, its address and the sentence that says it. */
  const go = (q: Query, replace = false) => {
    const to = addressOf(q);
    if (replace) history.replaceState(null, '', to);
    else history.pushState(null, '', to);
    showQuery(q);
    useAsk.getState().set(criteriaOf(q));
    return search(q);
  };
  /** The criteria searched on Akoste: what the page can tell is wrong is said, and the blank to fill opened. */
  const run = (c: Criteria) => {
    const q = queryOf(c, { today });
    const why = wrong(q);
    const ask = useAsk.getState();
    if (why) {
      say(why, 'error');
      setEditing(true);
      ask.openEditor(!q.city && !q.area ? 'place' : q.maxPrice && !(Number(q.maxPrice) > 0) ? 'budget' : 'dates');
      return;
    }
    ask.closeEditor(false);
    setEditing(false);
    void go(q);
  };
  const draft = (area: Area | null = null) => queryOf(useAsk.getState().q, { area, today });

  // The type and the order of the results show what is asked, each time it is asked.
  useLayoutEffect(() => {
    if (!query) return;
    const kind = select('kind');
    const sort = select('sort');
    if (kind) kind.value = query.kind;
    if (sort) sort.value = query.sort;
  }, [shown]);

  useEffect(() => {
    const back = () => {
      const q = asked();
      useAsk.getState().set(criteriaOf(q));
      showQuery(q);
      void search(q);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  const folded = searched && !editing;
  const tabs = ASK_TABS_COPY[lang()];
  return (
    <>
      <div class={`search-top horizon${searched ? ' searched' : ''}${folded ? ' folded' : ''}`}>
        <h1>{copy.title}</h1>
        <p class="lede">{copy.lede}</p>
        <HomeTabs
          label={tabs.label}
          names={tabs.tabs}
          panels={{
            sleep: (
              <>
                {searched && query && (
                  <button
                    type="button"
                    class={`search-summary${editing ? ' open' : ''}`}
                    id="search-summary"
                    aria-expanded={editing ? 'true' : 'false'}
                    aria-controls="search-ask"
                    onClick={() => setEditing(!editing)}
                  >
                    <svg aria-hidden="true">
                      <use href="#ic-search" />
                    </svg>
                    <span class="what">
                      {summaryOf(
                        query,
                        copy.summary,
                        copy.more.inArea,
                        Object.keys(clauses(criteriaOf(query), words)).length,
                      )}
                    </span>
                    <span class="edit">{editing ? copy.summary.collapse : copy.summary.edit}</span>
                  </button>
                )}
                <div class="search-ask" id="search-ask">
                  <form class="ask" id="ask" role="search" aria-label={copy.stay}>
                    <AskBox words={words} menu={ASK_MENU[lang()]} onAkoste={run} />
                  </form>
                  {!searched && (
                    <div class="chips" role="group" aria-label={examples.label}>
                      {examples.list.map(([text, said]) => (
                        <button key={text} type="button" class="chip" onClick={() => askExample(said, words)}>
                          {text}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ),
            trip: <AskTrip copy={tabs.trip} today={today} base="../" />,
            do: <AskThingsToDo copy={tabs.todo} today={today} base="../" />,
          }}
        />
      </div>

      <SearchResults
        copy={copy.results}
        onOrder={() => {
          const kind = select('kind')?.value || 'all';
          useAsk.getState().change({ kind: kind === 'all' ? null : kind, sort: select('sort')?.value || 'default' });
          void go(draft(), true);
        }}
        onClearArea={() => void go(queryOf({ ...useAsk.getState().q, area: null }, { today }))}
        onArea={area => void go({ ...draft(area), city: query ? query.city : '' })}
      />
    </>
  );
}
