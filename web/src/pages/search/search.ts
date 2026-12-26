import { S } from '@web/lib/akoste';
import { useSearch, type SearchCard, type SearchPin } from '@web/stores/search';

import {
  apiCity,
  areaAround,
  citiesOf,
  fill,
  get,
  homeHref,
  homes,
  journeyOf,
  MAX_FLEXIBLE,
  MAX_RADIUS,
  MAX_WINDOWS,
  money,
  nightsOf,
  plural,
  pointOf,
  quickOnes,
  refusal,
  roomHref,
  rooms,
  roomsFor,
  shortDay,
  shownCity,
  T,
  U,
  windowsOf,
  type Query,
  type Window,
} from '@web/lib/searchQuery';

function homeCard(
  l: any,
  total: any,
  q: Query,
  windows: Window[] | null = null,
): { card: SearchCard; pin: SearchPin | null } {
  const price =
    windows && windows[0] && windows[0].total !== undefined
      ? windows[0].total
      : total
        ? total.total
        : l.free
          ? 0
          : l.nightlyPrice * Math.max(1, nightsOf(q));
  return {
    card: { kind: 'home', id: l.id, listing: l, total, query: q, windows, price },
    pin: l.location
      ? {
          id: l.id,
          ...l.location,
          label: S().esc(l.title),
          href: homeHref(l, q),
          price: l.free ? T().freeW : money(l.nightlyPrice, l.currency),
          amount: l.nightlyPrice,
        }
      : null,
  };
}

function roomCard(t: any, q: Query): { card: SearchCard; pin: SearchPin | null } {
  return {
    card: {
      kind: 'room',
      id: t.id,
      type: t,
      query: q,
      price: t.nightlyPrice * roomsFor(t, q) * Math.max(1, nightsOf(q)),
    },
    pin: t.location
      ? {
          id: t.id,
          ...t.location,
          label: `${S().esc(t.name)} · ${S().esc(t.establishmentName)}`,
          href: roomHref(t, q),
          price: money(t.nightlyPrice, t.currency),
          amount: t.nightlyPrice,
        }
      : null,
  };
}

let run = 0;
let draws = 0;

/** The search of `q`: the homes and the rooms of each town, widened around a town while nothing is found, written in the store. */
export async function search(q: Query): Promise<void> {
  const W = T();
  const mine = ++run;
  const set = useSearch.setState;
  const say = (text: string, kind = '') => set({ status: { text, kind } });
  set({ cards: [], map: null });
  if (!S().api && !S().demo) return void say(W.prelaunch, 'info');
  if (!q.city && !q.area) {
    set({ title: W.start });
    return void say(W.needPlace, 'info');
  }
  set({ title: W.searching, busy: true });
  say('');
  // Several towns, separated by commas: each searched, their results one from each in turn, each once.
  const towns: (string | null)[] = q.area ? [null] : citiesOf(q.city);
  // Around a town: its point, then the area around it, doubled twice at most while nothing is found anywhere.
  let km = q.area || !q.radius ? 0 : Number(q.radius);
  const journey = !q.area && !q.flexible && q.travel ? journeyOf(q.travel) : null;
  let missing: string[] = [];
  let points: any[] = towns.map(() => null);
  if (km || journey) {
    points = await Promise.all(towns.map(town => pointOf(apiCity(town as string))));
    if (mine !== run) return;
    missing = towns.filter((_, i) => !points[i]) as string[];
    if (missing.length === towns.length) {
      set({ busy: false, title: W.refusedTitle });
      return void say(fill(W.placeNotFound, { city: missing.join(', ') }), 'error');
    }
  }
  const searched = towns.map((town, i) => ({ town, point: points[i] })).filter(each => !(km || journey) || each.point);
  const both = async (a: Query) =>
    Promise.all([
      a.kind === 'hotels' ? { status: 200, data: [] as any[] } : homes(a),
      a.kind === 'homes' ||
      a.flexible ||
      a.venues ||
      a.free ||
      a.pets ||
      a.journeyFrom ||
      a.amenities.length ||
      a.settings.length ||
      quickOnes(a).some(Boolean)
        ? { status: 200, data: [] as any[] }
        : rooms(a),
    ]);
  const askedOf = (each: { town: string | null; point: any }): Query =>
    each.point && journey
      ? { ...q, journeyFrom: each.point }
      : each.point
        ? { ...q, around: areaAround(each.point, km) }
        : each.town
          ? { ...q, city: each.town }
          : q;
  const all = () => Promise.all(searched.map(each => both(askedOf(each))));
  let answers = await all();
  if (mine !== run) return;
  const found = ([x, y]: { data: any }[]) =>
    (Array.isArray(x.data) && x.data.length) || (Array.isArray(y.data) && y.data.length);
  for (let step = 0; km && step < 2 && !answers.some(found) && km < MAX_RADIUS; step++) {
    km = Math.min(km * 2, MAX_RADIUS);
    answers = await all();
    if (mine !== run) return;
  }
  set({ busy: false });
  // Every town refused for the same reason: the API's refusal is the search's.
  const refused = answers.find(([x]) => x.status !== 200);
  if (refused && answers.every(([x]) => x.status !== 200)) {
    set({ title: W.refusedTitle });
    return void say(refusal(refused[0]), 'error');
  }
  const interleave = (lists: any[][]) => {
    const seen = new Set();
    const out: any[] = [];
    for (let rank = 0; rank < Math.max(0, ...lists.map(l => l.length)); rank++)
      for (const l of lists) {
        const item = l[rank];
        if (item && !seen.has(item.id)) {
          seen.add(item.id);
          out.push(item);
        }
      }
    return out;
  };
  const rows = (x: { status: number; data: any }) => (x.status === 200 && Array.isArray(x.data) ? x.data : []);
  const list = interleave(answers.map(([x]) => rows(x)));
  const maxCents = q.maxPrice ? Number(q.maxPrice) * 100 : Infinity;
  const types = interleave(answers.map(([, y]) => rows(y))).filter(
    t => Math.ceil(q.guests / t.capacity) <= Math.min(10, t.freeUnits) && t.nightlyPrice <= maxCents,
  );
  let windows: (Window[] | null)[] = list.map(() => null);
  let flexibleList = list;
  if (q.flexible) {
    const candidates = list.filter(l => !l.example).slice(0, MAX_FLEXIBLE);
    const free = await Promise.all(
      candidates.map(async l => {
        const c = await get(
          `/listings/${encodeURIComponent(l.id)}/calendar?from=${encodeURIComponent(q.from)}&to=${encodeURIComponent(q.to)}`,
        );
        if (c.status !== 200 || !Array.isArray(c.data)) return null;
        const priced: Window[] = [];
        // A stay fits when the home would price it: its stay limits, its arrival days and its booking window decide.
        for (const w of windowsOf(c.data, q.nights)) {
          if (priced.length >= MAX_WINDOWS) break;
          const p = await get(
            `/listings/${encodeURIComponent(l.id)}/price?checkIn=${w.checkIn}&checkOut=${w.checkOut}&guests=${q.guests}`,
          );
          if (p.status === 200 && p.data) priced.push({ ...w, total: p.data.total, currency: p.data.currency });
        }
        return priced.length ? priced : null;
      }),
    );
    if (mine !== run) return;
    flexibleList = candidates.filter((_, i) => free[i]);
    windows = free.filter(Boolean);
  }
  const totals =
    !q.flexible && q.checkIn && q.checkOut
      ? await Promise.all(
          list.map(async l => {
            if (l.free) return null;
            const p = await get(
              `/listings/${encodeURIComponent(l.id)}/price?checkIn=${encodeURIComponent(q.checkIn)}&checkOut=${encodeURIComponent(q.checkOut)}&guests=${q.guests}`,
            );
            return p.status === 200 ? p.data : null;
          }),
        )
      : list.map(() => null);
  if (mine !== run) return;
  let shown = q.flexible
    ? flexibleList.map((l, i) => homeCard(l, null, q, windows[i]))
    : [...list.map((l, i) => homeCard(l, totals[i], q)), ...types.map(t => roomCard(t, q))];
  if (q.sort === 'price')
    shown = shown
      .map((c, i) => ({ c, i }))
      .sort((a, b) => a.c.card.price - b.c.card.price || a.i - b.i)
      .map(x => x.c);
  const named = searched
    .filter(each => each.town)
    .map(each => shownCity(apiCity(each.town as string)))
    .join(', ');
  const where = q.region
    ? U().regionIn(q.region, W.lang)
    : q.area
      ? W.inArea
      : journey
        ? fill(W.journey, { minutes: journey.minutes, mode: W.modes[journey.mode], city: named })
        : km
          ? fill(W.around, { km, city: named })
          : fill(W.inCity, { city: named });
  const widened = km && km > Number(q.radius) ? fill(W.widened, { from: q.radius, km }) : '';
  const unknown = missing.length ? fill(W.placeNotFound, { city: missing.join(', ') }) : '';
  const period = q.flexible
    ? fill(W.period, { nights: plural(q.nights, W.nights), from: shortDay(q.from), to: shortDay(q.to) })
    : '';
  // The SNCF's timetable is open data under the ODbL: a journey worked out from it says so.
  const source =
    journey && journey.mode === 'transit'
      ? W.trainSource
      : journey && list.some(l => l.travelEstimated)
        ? W.estimated
        : '';
  if (!shown.length) {
    set({ title: fill(W.noneTitle, { where }) });
    say(
      [
        unknown,
        widened,
        source,
        q.flexible ? W.noneFlexible : W.noneBody,
        !q.flexible && !(q.checkIn && q.checkOut) ? W.addDates : '',
      ]
        .filter(Boolean)
        .join(' '),
      'info',
    );
  } else {
    set({ title: fill(W.found, { found: plural(shown.length, W.places), where }) });
    const notes = [
      unknown,
      widened,
      period,
      source,
      !q.flexible && !(q.checkIn && q.checkOut) ? W.addDates : '',
    ].filter(Boolean);
    if (notes.length) say(notes.join(' '), 'info');
  }
  const pins = shown.map(c => c.pin).filter(Boolean) as SearchPin[];
  set({
    cards: shown.map(c => c.card),
    map: (window as any).AkosteMap && (pins.length || q.area) ? { pins, drawn: ++draws } : null,
  });
}
