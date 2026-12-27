import type { Criteria, Said, Extra } from '@web/lib/ask';
import type { Area, Query } from '@web/lib/searchQuery';

/**
 * The search page's request (ADR 236's sentence, on search/): what is searched, said by the home page's sentence with blanks, and
 * what a search asks beyond what the sentence says — a journey from a town, a period and its nights, the filters, the order. The
 * page's address is read into the criteria the sentence shows (`criteriaOf`), and the criteria are searched as the address says
 * (`queryOf`). Pure: it imports nothing, so that its tests run it as it is (tests/site/ask-search.test.mjs).
 */
export type SearchCriteria = Criteria & {
  /** A journey from the town instead of a radius around it (`driving-30`), or nothing. */
  travel: string;
  /** Flexible dates: a period (from, to) and the nights in it, instead of an arrival and a departure. */
  flexible: boolean;
  from: string;
  to: string;
  venues: boolean;
  sort: string;
};

/** The words the sentence says on the search page beyond the home page's: the map's zone, a journey, a period. */
export type AskMoreWords = {
  /** The place blank when the search is the map's zone. */
  inArea: string;
  /** A journey from the towns: « à {t} de {p} ». */
  journey: string;
  /** A period: « entre le {a} et le {b} ». */
  between: string;
  /** Several towns, one or the other. */
  or: string;
  night: [string, string];
  /** The towns suggested as the place is typed. */
  suggested: string;
  around: string;
  /** The radii and the journeys the place blank offers: [value, words]. */
  radii: [string, string][];
  flexible: string;
  from: string;
  to: string;
  nights: string;
};

export type Blanks = Record<'kind' | 'place' | 'dates' | 'guests' | 'budget', Said> & { extras: Extra[] };

/**
 * The words of the clauses every filter is said by, after the sentence's blanks: « noté 4,5 et plus », « avec Wi-Fi et parking »,
 * « au bord de la mer », « animaux acceptés et annulation flexible », « annonce en anglais ». Each phrase is said in the sentence as
 * it is, and capitalised in its editor.
 */
export type ClauseWords = {
  /** The blank that adds a clause not said yet. */
  more: string;
  /** What a clause's editor says to take it out. */
  anything: string;
  and: string;
  rated: string;
  ratings: [string, string][];
  with: string;
  amenities: [string, string][];
  settings: [string, string][];
  options: [string, string][];
  language: string;
  languages: [string, string][];
};

export type Clauses = Partial<Record<'rating' | 'amenities' | 'setting' | 'options' | 'language', Said>>;
export const OPTIONS = ['pets', 'instant', 'flexibleCancellation', 'verified', 'deals'] as const;

/** Several values, as a sentence lists them: « Wi-Fi, cuisine et parking ». */
export const listed = (items: string[], and: string): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`;

const wordOf = (pairs: [string, string][], value: string) => pairs.find(([v]) => v === value)?.[1];

/**
 * The clauses the criteria say, only those set: a lowest rating, the amenities, the setting (a setting the words do not name is said
 * as understand.js says it, from `extras`), the options (pets, instant booking, flexible cancellation, verified, a deal), the
 * listing's language.
 */
export function clausesOf(c: Partial<Criteria>, W: ClauseWords, extras: Extra[] = []): Clauses {
  const out: Clauses = {};
  const rating = c.minRating && wordOf(W.ratings, c.minRating);
  if (rating) out.rating = { text: fill(W.rated, { r: rating }) };
  const amenities = (c.amenities || []).map(a => wordOf(W.amenities, a) || a);
  if (amenities.length) out.amenities = { text: fill(W.with, { list: listed(amenities, W.and) }) };
  const settings = (c.settings || []).map(
    s =>
      wordOf(W.settings, s) ||
      (extras.find(x => x.field === `setting:${s}`)?.text || s).replace(/^./, ch => ch.toLowerCase()),
  );
  if (settings.length) out.setting = { text: listed(settings, W.and) };
  const options = OPTIONS.filter(k => c[k]).map(k => wordOf(W.options, k) as string);
  if (options.length) out.options = { text: listed(options, W.and) };
  const language = c.writtenIn && wordOf(W.languages, c.writtenIn);
  if (language) out.language = { text: fill(W.language, { l: language }) };
  return out;
}

/**
 * What the home page's address of a search (understand.js's `searchQuery`) leaves out: the filters only the clauses say, in the
 * search page's parameters.
 */
export function filterParams(c: Partial<Criteria>): string {
  const p = new URLSearchParams();
  if (c.instant) p.set('instant', 'true');
  if (c.flexibleCancellation) p.set('cancellation', 'flexible');
  if (c.verified) p.set('verified', 'true');
  if (c.minRating) p.set('minRating', c.minRating);
  if (c.deals) p.set('deals', 'true');
  if (c.writtenIn) p.set('writtenIn', c.writtenIn);
  if (c.amenities && c.amenities.length) p.set('amenities', c.amenities.join(','));
  return p.toString();
}

const AREA = ['south', 'west', 'north', 'east'] as const;
const DAY = 86400000;
const parse = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));
const nightsBetween = (a: string, b: string) => Math.round((parse(b) - parse(a)) / DAY);

/** What the address asks (`asked()`), as the sentence's criteria: every blank filled from it, the rest carried along. */
export function criteriaOf(q: Query): SearchCriteria {
  const flexible = Boolean(q.flexible);
  return {
    city: q.city || null,
    region: q.region || null,
    area: q.area || null,
    radius: q.radius || null,
    travel: q.travel || '',
    checkIn: !flexible && q.checkIn ? q.checkIn : null,
    checkOut: !flexible && q.checkOut ? q.checkOut : null,
    nights: flexible
      ? q.nights || null
      : q.checkIn && q.checkOut
        ? nightsBetween(q.checkIn, q.checkOut)
        : null,
    month: null,
    guests: q.guests || 2,
    maxPrice: q.maxPrice && Number(q.maxPrice) > 0 ? Number(q.maxPrice) : null,
    pets: q.pets,
    free: q.free,
    kind: q.kind && q.kind !== 'all' ? q.kind : null,
    settings: [...q.settings],
    flexible,
    from: flexible ? q.from : '',
    to: flexible ? q.to : '',
    instant: q.instant,
    flexibleCancellation: q.flexibleCancellation,
    verified: q.verified,
    minRating: q.minRating,
    deals: q.deals,
    writtenIn: q.writtenIn,
    amenities: [...q.amenities],
    venues: q.venues,
    sort: q.sort || 'default',
  };
}

/**
 * A month and its nights with no day (« 4 nuits en juillet », said in the place blank or by an example) as a period: the month,
 * from `today` when it is this one, and the nights — as understand.js's `searchQuery` sends them from the home page.
 */
export function periodOf(month: number, nights: number, today: string): { from: string; to: string } | null {
  const t = parse(today);
  const now = new Date(t);
  const y = now.getUTCFullYear();
  const first = Date.UTC(y, month, 1);
  const from = now.getUTCMonth() === month ? t : first >= t ? first : Date.UTC(y + 1, month, 1);
  const to = Date.UTC(new Date(from).getUTCFullYear(), new Date(from).getUTCMonth() + 1, 1);
  return (to - from) / DAY >= nights ? { from: iso(from), to: iso(to) } : null;
}

/**
 * The search the criteria ask, as the page's address and the API read it (the former form's `read`). `area` is the map's, once it
 * was moved: a region is kept only while the map shows its own area; a radius and a journey are a town's, never an area's.
 */
export function queryOf(c: Partial<SearchCriteria> & Criteria, { area = null, today }: { area?: Area | null; today: string }): Query {
  const regionArea = (c.region && (c.area as Area | null)) || null;
  const region =
    c.region && (!area || (regionArea && AREA.every(k => area[k] === regionArea[k]))) ? c.region : null;
  const zone: Area | null = region ? regionArea : area || ((c.area as Area | null) ?? null);
  const period =
    !c.flexible && !c.checkIn && c.month !== null && c.month !== undefined && c.nights
      ? periodOf(c.month, c.nights, today)
      : null;
  const flexible = Boolean(c.flexible || period);
  const town = !zone && !region;
  return {
    city: region ? '' : c.city || '',
    region,
    area: zone,
    checkIn: flexible ? '' : c.checkIn || '',
    checkOut: flexible ? '' : c.checkOut || '',
    guests: Math.max(1, Math.round(Number(c.guests) || 2)),
    maxPrice: c.maxPrice ? String(c.maxPrice) : '',
    pets: Boolean(c.pets),
    free: Boolean(c.free),
    instant: Boolean(c.instant),
    flexibleCancellation: Boolean(c.flexibleCancellation),
    verified: Boolean(c.verified),
    minRating: c.minRating || '',
    deals: Boolean(c.deals),
    writtenIn: c.writtenIn || '',
    venues: Boolean(c.venues),
    amenities: [...(c.amenities || [])],
    settings: [...(c.settings || [])],
    kind: c.kind || 'all',
    sort: c.sort || 'default',
    radius: town && !c.travel && c.radius ? String(c.radius) : '',
    travel: town && c.travel ? c.travel : '',
    flexible,
    from: period ? period.from : flexible ? c.from || '' : '',
    to: period ? period.to : flexible ? c.to || '' : '',
    nights: flexible ? Number(c.nights) || 0 : 0,
  };
}

/** The filters chosen beyond the sentence's blanks, as the « Filtres » button counts them. */
export const filtersChosen = (c: Partial<Criteria>): number =>
  (c.amenities || []).length +
  (c.settings || []).length +
  [c.pets, c.free, c.instant, c.flexibleCancellation, c.verified, c.minRating, c.deals, c.writtenIn].filter(Boolean)
    .length;

/** A day of a period as the sentence says the stay's days (understand.js's `blanks`): in figures in French (ADR 185). */
function days(a: string, b: string, lang: string): [string, string] {
  const fmt = (d: string, o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', { ...o, timeZone: 'UTC' }).format(new Date(parse(d)));
  if (lang === 'fr') {
    const figures = (d: string) => fmt(d, { day: '2-digit', month: '2-digit', year: 'numeric' });
    return [figures(a), figures(b)];
  }
  const same = a.slice(0, 7) === b.slice(0, 7);
  return [same ? fmt(a, { day: 'numeric' }) : fmt(a, { day: 'numeric', month: 'short' }), fmt(b, { day: 'numeric', month: 'short' })]; // prettier-ignore
}

/**
 * The blanks understand.js says, and what the search page says beyond them: the map's zone, a journey from the towns, a period and
 * its nights. Without the page's words (the home page), the blanks are understand.js's, unchanged.
 */
export function moreSaid(b: Blanks, c: Partial<SearchCriteria> & Criteria, more: AskMoreWords | undefined, lang: string): Blanks {
  if (!more) return b;
  const out = { ...b };
  if (c.area && !c.region) out.place = { text: more.inArea };
  else if (c.city && c.travel) {
    const words = more.radii.find(([v]) => v === c.travel)?.[1] || c.travel;
    const towns = c.city.split(/\s*,\s*/).join(` ${more.or} `);
    const elided = /^[aeiouyàâéèêëîïôûh]/i.test(towns) ? more.journey.replace('de {p}', "d'{p}") : more.journey;
    out.place = { text: fill(elided, { t: words, p: towns }) };
  }
  if (c.flexible && c.from && c.to) {
    const [a, z] = days(c.from, c.to, lang);
    const n = Number(c.nights) || 0;
    out.dates = {
      text: fill(more.between, { a, b: z }) + (n ? ` (${fill(more.night[n > 1 ? 1 : 0], { n })})` : ''),
      loose: true,
    };
  }
  return out;
}

/**
 * The sentence the blanks and the clauses say, as a person would send it to an assistant (understand.js's `sentence`, from what the
 * page shows, and every filter): the questions left empty are left out.
 */
export function sentenceOf(b: Blanks, clauses: Clauses, words: { lead: string; forW: string }): string {
  const parts = [words.lead, b.kind.text];
  if (!b.place.empty) parts.push(b.place.text);
  if (!b.dates.empty) parts.push(b.dates.text);
  parts.push(`${words.forW} ${b.guests.text}`);
  let out = parts.join(' ');
  if (!b.budget.empty) out += `, ${b.budget.text}`;
  for (const k of ['rating', 'amenities', 'setting', 'options', 'language'] as const)
    if (clauses[k]) out += `, ${clauses[k]!.text}`;
  return `${out}.`.replace(/[\u00a0\u202f]/g, ' ');
}
