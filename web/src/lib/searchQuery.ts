import { S } from '@web/lib/akoste';

/**
 * What a search asks, as the page's address, the form and the API read it (the site's former search.js): the address of a search, the rules
 * the form can tell before asking, the API's requests for the homes and the rooms, and the helpers of a flexible place or
 * flexible dates. The page decides nothing the API does not.
 */

/** The words of the search page (`window.AKOSTE_SEARCH`). */
export const T = (): Record<string, any> => (window as any).AKOSTE_SEARCH;

export type Area = { south: string; west: string; north: string; east: string };
export type Point = { latitude: number; longitude: number };

export type Query = {
  city: string;
  region: string | null;
  area: Area | null;
  checkIn: string;
  checkOut: string;
  guests: number;
  maxPrice: string;
  pets: boolean;
  free: boolean;
  instant: boolean;
  flexibleCancellation: boolean;
  verified: boolean;
  minRating: string;
  deals: boolean;
  writtenIn: string;
  venues: boolean;
  amenities: string[];
  settings: string[];
  kind: string;
  sort: string;
  radius: string;
  travel: string;
  flexible: boolean;
  from: string;
  to: string;
  nights: number;
  // What one town of a search asks (set by the search, never by the form).
  around?: Area;
  journeyFrom?: Point;
};

export const AREA = ['south', 'west', 'north', 'east'] as const;
export const KINDS = ['all', 'homes', 'hotels'];
export const SORTS = ['default', 'rating', 'price', 'distance'];
export const LIST = ['amenities', 'settings'] as const;
export const RADII = ['20', '50', '100'];
export const RATINGS = ['4', '4.5'];
export const LANGUAGES = ['fr', 'en', 'es', 'de', 'it', 'pt', 'nl'];
// A journey from the town instead of a radius around it (ADR 175): a mode and its minutes, timed by the API's travel-time service.
export const JOURNEYS = ['driving-30', 'driving-60', 'transit-60', 'transit-120', 'cycling-30', 'walking-15'];
export const MAX_RADIUS = 300;
export const MAX_TOWNS = 5;
export const MAX_PERIOD = 62;
export const MAX_FLEXIBLE = 12;
export const MAX_WINDOWS = 3;

export const journeyOf = (travel: string) => {
  const [mode, minutes] = travel.split('-');
  return { mode, minutes: Number(minutes) };
};

/** A read of the API in the page's language; a network that fails is an answer too (status 0). */
// Signed in, the search is the person's own: a test account finds the test listings too (ADR 212); a token gone stale reads as no one.
export const get = (path: string) =>
  S()
    .call<any>(path, { language: T().lang, auth: S().token.get() || undefined })
    .catch(() => ({ status: 0, data: null as any }));

export const fill = (str: string, v: Record<string, unknown>) =>
  str.replace(/\{(\w+)\}/g, (_, k) => (v[k] === undefined ? '' : String(v[k])));
export const plural = (n: number, [one, many]: string[]) => fill(n > 1 ? many : one, { n });
export const money = (cents: number, currency?: string) =>
  new Intl.NumberFormat(T().locale, {
    style: 'currency',
    currency: currency || 'EUR',
    maximumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);

// The regions the home page names, read by understand.js: a known name gives its area, any other text none.
export const U = (): any => (window as any).AkosteUnderstand;
export function regionOf(text: string | null): { region: string; area: Area } | null {
  const said = U() && text ? U().placeOf(String(text), T().lang) : null;
  return said && said.region ? { region: said.region, area: said.area } : null;
}
// A region of France is searched by its ISO 3166-2 code: the listings whose address's postal code is in it, not a box of the map.
export const codeOf = (q: Query): string | null => (q.region && U() && U().regionCode(q.region)) || null;

/** What the address asks, as the form and the API read it. */
export function asked(): Query {
  const p = new URLSearchParams(location.search);
  // A region the home page names (Bretagne, the Alps) is searched as its area, and said by its name.
  const named = regionOf(p.get('region'));
  const area = AREA.every(k => p.get(k))
    ? (Object.fromEntries(AREA.map(k => [k, p.get(k)])) as Area)
    : named
      ? named.area
      : null;
  const list = (k: string) => (p.get(k) || '').split(',').filter(Boolean);
  return {
    city: named ? '' : (p.get('city') || '').trim(),
    region: named ? named.region : null,
    area,
    checkIn: p.get('checkIn') || '',
    checkOut: p.get('checkOut') || '',
    guests: Math.max(1, Number.parseInt(p.get('guests') || '2', 10) || 2),
    maxPrice: p.get('maxPrice') || '',
    pets: p.get('pets') === 'true',
    free: p.get('free') === 'true',
    instant: p.get('instant') === 'true',
    flexibleCancellation: p.get('cancellation') === 'flexible',
    verified: p.get('verified') === 'true',
    minRating: RATINGS.includes(p.get('minRating') || '') ? (p.get('minRating') as string) : '',
    deals: p.get('deals') === 'true',
    writtenIn: LANGUAGES.includes(p.get('writtenIn') || '') ? (p.get('writtenIn') as string) : '',
    venues: p.get('venues') === 'true',
    amenities: list('amenities'),
    settings: list('settings'),
    kind: KINDS.includes(p.get('kind') || '') ? (p.get('kind') as string) : 'all',
    sort: SORTS.includes(p.get('sort') || '') ? (p.get('sort') as string) : 'default',
    radius: RADII.includes(p.get('radius') || '') ? (p.get('radius') as string) : '',
    travel: JOURNEYS.includes(p.get('travel') || '') ? (p.get('travel') as string) : '',
    flexible: Boolean(p.get('from') || p.get('to') || p.get('nights')),
    from: p.get('from') || '',
    to: p.get('to') || '',
    nights: Number.parseInt(p.get('nights') || '', 10) || 0,
  };
}

// The quick filters (instant booking, flexible cancellation, verified, a lowest rating) are the API's own parameters, and the
// same in the page's address; a hotel's rooms answer none of them, so a search that asks one shows the homes alone.
// A deal (a discount on the stay) and the language a listing is written in are the same kind: the homes' alone, in the address.
export const quickOnes = (q: Query) => [
  q.instant,
  q.flexibleCancellation,
  q.verified,
  q.minRating,
  q.deals,
  q.writtenIn,
];
function quick(q: Query, p: URLSearchParams) {
  if (q.instant) p.set('instant', 'true');
  if (q.flexibleCancellation) p.set('cancellation', 'flexible');
  if (q.verified) p.set('verified', 'true');
  if (q.minRating) p.set('minRating', q.minRating);
  if (q.deals) p.set('deals', 'true');
  if (q.writtenIn) p.set('writtenIn', q.writtenIn);
}

/** The address of a search: only what differs from the defaults, the API's own parameter kept (where it is heard). */
export function addressOf(q: Query): string {
  const p = new URLSearchParams();
  const override = S().override as string | undefined;
  if (override) p.set('api', override);
  if (q.area && !codeOf(q)) for (const k of AREA) p.set(k, q.area[k]);
  else if (q.city) p.set('city', q.city);
  if (q.region) p.set('region', q.region);
  if (!q.area && q.city && q.radius) p.set('radius', q.radius);
  if (!q.area && q.city && q.travel) p.set('travel', q.travel);
  if (q.flexible) {
    if (q.from) p.set('from', q.from);
    if (q.to) p.set('to', q.to);
    if (q.nights) p.set('nights', String(q.nights));
  } else {
    if (q.checkIn) p.set('checkIn', q.checkIn);
    if (q.checkOut) p.set('checkOut', q.checkOut);
  }
  p.set('guests', String(q.guests));
  if (q.maxPrice) p.set('maxPrice', q.maxPrice);
  if (q.pets) p.set('pets', 'true');
  if (q.free) p.set('free', 'true');
  quick(q, p);
  if (q.venues) p.set('venues', 'true');
  for (const k of LIST) if (q[k].length) p.set(k, q[k].join(','));
  if (q.kind !== 'all') p.set('kind', q.kind);
  if (q.sort !== 'default') p.set('sort', q.sort);
  return `${location.pathname}?${p}`;
}

/** The filters chosen, as the summary counts them. */
export const chosenFilters = (q: Query) =>
  q.amenities.length + q.settings.length + [q.pets, q.free, ...quickOnes(q)].filter(Boolean).length;

/** A day `days` after `day`, both YYYY-MM-DD: the API's dates are days, never instants. */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

/** What the page can tell before asking: the rules of a search the form breaks, in the page's words. */
export function wrong(q: Query): string | null {
  const W = T();
  if (!q.city && !q.area) return W.needPlace;
  if (!!q.checkIn !== !!q.checkOut) return W.errors.DatesNotPaired;
  if (q.checkIn && q.checkOut && q.checkOut <= q.checkIn) return W.errors.NoNight;
  if (q.maxPrice && !(Number(q.maxPrice) > 0)) return W.errors.InvalidMaxPrice;
  if (q.flexible) {
    if (!q.from || !q.to) return W.periodNeeded;
    if (!(q.nights >= 1 && q.nights <= 30)) return W.nightsNeeded;
    const span = daysBetween(q.from, q.to);
    if (span < q.nights || span > MAX_PERIOD) return fill(W.periodTooLong, { max: MAX_PERIOD });
  }
  return null;
}

// The API names a refused search in its message; the page says it in its words where it knows the rule.
export function refusal(r: { status: number; data: any } | null): string {
  const W = T();
  const name = r && r.data && r.data.error;
  if (name && W.errors[name]) return W.errors[name];
  if (r && r.status === 0) return W.network;
  return fill(W.failed, { why: (r && r.data && r.data.message) || (r && r.status) || '?' });
}

// The API knows a city by its own name: a city said in the reader's language is asked by that name, as on the home page.
export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
const API_CITY: Record<string, string> = { lisbonne: 'Lisbon', seville: 'Seville', barcelone: 'Barcelona', londres: 'London', bruxelles: 'Brussels', geneve: 'Geneva' }; // prettier-ignore
export const apiCity = (city: string) => API_CITY[norm(city)] || city;
// And back: a city the API names is shown in the reader's language, on the cards and in the title.
const READER_CITY: Record<string, Record<string, string>> = { fr: { Lisbon: 'Lisbonne', Seville: 'Séville', Barcelona: 'Barcelone', London: 'Londres', Brussels: 'Bruxelles', Geneva: 'Genève' } }; // prettier-ignore
export const shownCity = (city: string) => (READER_CITY[T().lang] && READER_CITY[T().lang][city]) || city;

function place(q: Query): Record<string, string> {
  const code = codeOf(q);
  if (code) return { region: code };
  return q.area ? { ...q.area } : { city: apiCity(q.city) };
}

/** The area `km` around a point, as the API reads an area (its four edges, inside the map). */
export function areaAround({ latitude, longitude }: Point, km: number): Area {
  const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
  const r = (v: number) => String(Math.round(v * 1e6) / 1e6);
  const dLat = km / 111.195;
  const dLon = km / (111.195 * Math.max(Math.cos((latitude * Math.PI) / 180), 0.01));
  return {
    south: r(clamp(latitude - dLat, -90, 90)),
    west: r(clamp(longitude - dLon, -180, 180)),
    north: r(clamp(latitude + dLat, -90, 90)),
    east: r(clamp(longitude + dLon, -180, 180)),
  };
}

export type Window = { checkIn: string; checkOut: string; total?: number; currency?: string };

/** The stays of `nights` nights inside the runs of free nights, the earliest first, each after the last one ends. */
export function windowsOf(calendar: { date: string; available: boolean }[], nights: number): Window[] {
  const found: Window[] = [];
  let run: string[] = [];
  const close = () => {
    for (let start = 0; start + nights <= run.length; start += nights)
      found.push({ checkIn: run[start], checkOut: addDays(run[start + nights - 1], 1) });
    run = [];
  };
  for (const night of calendar) {
    if (night.available && (!run.length || addDays(run[run.length - 1], 1) === night.date)) run.push(night.date);
    else {
      close();
      if (night.available) run.push(night.date);
    }
  }
  close();
  return found;
}

/** The towns a destination names: one, or several separated by commas (five at most). */
export const citiesOf = (text: string) =>
  [
    ...new Set(
      String(text || '')
        .split(',')
        .map(town => town.trim())
        .filter(Boolean),
    ),
  ].slice(0, MAX_TOWNS);

// A town's point, asked once a page: the same town searched again is not asked again, and a town picked among the
// suggestions is not asked at all.
const points = new Map<string, Promise<Point | null> | null>();
const keyOf = (city: string) => norm(city);
export async function pointOf(city: string): Promise<Point | null> {
  if (!points.has(keyOf(city)))
    points.set(keyOf(city), (window as any).AkostePlaces ? (window as any).AkostePlaces.point(city, T().lang) : null);
  return points.get(keyOf(city)) ?? null;
}
/** A town picked among the suggestions: its point is known. */
export const knownPoint = (city: string, point: Point) => points.set(keyOf(apiCity(city)), Promise.resolve(point));

export function homes(q: Query) {
  // A journey starts from the town's point: the API looks as far as it could go, and keeps what it reaches in time.
  const from = q.journeyFrom
    ? (({ mode, minutes }) => ({
        travelFrom: `${q.journeyFrom!.latitude},${q.journeyFrom!.longitude}`,
        travelMinutes: String(minutes),
        travelMode: mode,
      }))(journeyOf(q.travel))
    : null;
  const p = new URLSearchParams({ ...(from || q.around || place(q)), guests: String(q.guests) });
  if (q.checkIn || q.checkOut) {
    p.set('checkIn', q.checkIn);
    p.set('checkOut', q.checkOut);
  }
  if (q.maxPrice) {
    const cents = Math.round(Number(q.maxPrice) * 100);
    p.set('maxPrice', Number.isFinite(cents) ? String(cents) : q.maxPrice);
  }
  if (q.pets) p.set('pets', 'true');
  if (q.free) p.set('free', 'true');
  quick(q, p);
  if (q.venues) p.set('venues', 'true');
  for (const k of LIST) if (q[k].length) p.set(k, q[k].join(','));
  if (q.sort === 'rating') p.set('sort', 'rating');
  // The nearest first is measured from the centre of an area: the map's, or the circle around a town; a city alone keeps its order.
  const areaSearched = from || q.around || (q.area && !codeOf(q));
  if (q.sort === 'distance' && areaSearched) p.set('sort', 'distance');
  return get(`/listings?${p}`);
}

export function rooms(q: Query) {
  // A hotel's address has no postal code yet: its rooms are not in a region's search.
  if (codeOf(q) && !q.around) return Promise.resolve({ status: 200, data: [] as any[] });
  // A hotel's rooms are searched for nights (GET /room-types requires from and to): without dates, none is asked for, and the
  // page says to add them.
  if (!q.checkIn || !q.checkOut) return Promise.resolve({ status: 200, data: [] as any[] });
  const p = new URLSearchParams({ ...(q.around || place(q)), guests: String(q.guests) });
  p.set('from', q.checkIn);
  p.set('to', q.checkOut);
  return get(`/room-types?${p}`);
}

export const stayOf = (q: Pick<Query, 'checkIn' | 'checkOut' | 'guests'>) =>
  q.checkIn && q.checkOut
    ? `checkIn=${encodeURIComponent(q.checkIn)}&checkOut=${encodeURIComponent(q.checkOut)}&guests=${q.guests}`
    : `guests=${q.guests}`;
export const lead = () => (S().keep ? `${S().keep}&` : '?');
// A day of a stay in few words: in figures in French (« 18/12/2026 », ADR 185), "18 Dec" in English.
export const shortDay = (day: string): string =>
  (S().figures as (d: string, l: string, o: object) => string)(day, T().locale, { day: 'numeric', month: 'short' });
export const nightsOf = (q: Query) =>
  q.checkIn && q.checkOut ? Math.round((Date.parse(q.checkOut) - Date.parse(q.checkIn)) / 86400000) : 0;

/** The link of a home's card, for the stay asked (or a free stay of a period). */
export const homeHref = (l: any, q: Pick<Query, 'checkIn' | 'checkOut' | 'guests'>) =>
  `../listing/${lead()}${stayOf(q)}#${encodeURIComponent(l.id)}`;

/** The rooms a party needs of a type, and the link of its card. */
export const roomsFor = (t: any, q: Query) => Math.ceil(q.guests / t.capacity);
export const roomHref = (t: any, q: Query) =>
  `../room/${lead()}${stayOf(q)}&rooms=${roomsFor(t, q)}#${encodeURIComponent(t.establishmentId)}/${encodeURIComponent(t.id)}`;

/** What to check on the way to a home, and its way on Google Maps (ADR 178): only a Google Maps link is ever made. */
export function journeyOfListing(l: any): { advice: string[]; maps: string | null } | null {
  const advice = (l.travelAdvice || []).map((code: string) => T().advice[code]).filter(Boolean);
  const maps =
    typeof l.travelDirections === 'string' && l.travelDirections.startsWith('https://www.google.com/maps/dir/')
      ? l.travelDirections
      : null;
  return advice.length || maps ? { advice, maps } : null;
}
