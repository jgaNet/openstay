// The search page (site/search/, site/en/search/): the homes and the hotels' rooms of a place, for a stay, read from the
// API — GET /listings for the homes (the city or the map's area, the dates, the guests and the filters), GET /room-types
// for the rooms — with each home's total for the stay (GET /listings/{id}/price), on cards and on a map whose "search this
// area" searches the rectangle it shows. What is asked is the page's address, so a search can be shared, kept and gone
// back to. A refusal is the name of the rule, in the page's words. The cards are built from text, never from markup.
// A destination may name several towns, separated by commas: each is searched, their results one from each in turn.
// The destination suggests the towns of the world as one types (places.js). A flexible place is a radius around a town (its point
// from the suggestion picked, or asked of the same service): the area around it is searched, and
// doubled twice at most when it finds nothing, the page saying how far. Flexible dates are a period and a number of nights: each
// home's free nights in the period (GET /listings/{id}/calendar) give up to three stays that fit, each priced as the home prices
// it (GET /listings/{id}/price); a home with none is left out. The page decides nothing the API does not.
(() => {
  'use strict';
  const S = window.Akoste;
  const T = window.AKOSTE_SEARCH;
  const form = document.getElementById('search-form');
  const F = form.elements;
  const status = document.getElementById('search-status');
  const title = document.getElementById('results-title');
  const cards = document.getElementById('results');
  const mapBox = document.getElementById('results-map');
  const AREA = ['south', 'west', 'north', 'east'];
  const KINDS = ['all', 'homes', 'hotels'];
  const SORTS = ['default', 'rating', 'price', 'distance'];
  const LIST = ['amenities', 'settings'];
  const RADII = ['20', '50', '100'];
  // What to check on the way to a home, from its surroundings, and its way on Google Maps for the exact time (ADR 178). Only a link
  // to Google Maps is made, whatever the answer holds.
  function journeyNote(l) {
    const advice = (l.travelAdvice || []).map(code => T.advice[code]).filter(Boolean);
    const maps =
      typeof l.travelDirections === 'string' && l.travelDirections.startsWith('https://www.google.com/maps/dir/')
        ? el('a', { href: l.travelDirections, target: '_blank', rel: 'noopener noreferrer' }, T.directions)
        : null;
    if (!advice.length && !maps) return null;
    return el('p', { class: 'journey-note' }, advice.length ? el('span', {}, advice.join(' ')) : null, maps);
  }

  // A journey from the town instead of a radius around it (ADR 175): a mode and its minutes, timed by the API's travel-time service.
  const JOURNEYS = ['driving-30', 'driving-60', 'transit-60', 'transit-120', 'cycling-30', 'walking-15'];
  const journeyOf = travel => {
    const [mode, minutes] = travel.split('-');
    return { mode, minutes: Number(minutes) };
  };
  const MAX_RADIUS = 300;
  const MAX_TOWNS = 5;
  const MAX_PERIOD = 62;
  const MAX_FLEXIBLE = 12;
  const MAX_WINDOWS = 3;
  let run = 0;
  /** A read of the API in the page's language; a network that fails is an answer too (status 0). */
  // Signed in, the search is the person's own: a test account finds the test listings too (ADR 212); a token gone stale reads as no one.
  const get = path =>
    S.call(path, { language: T.lang, auth: S.token.get() || undefined }).catch(() => ({ status: 0, data: null }));

  const fill = (str, v) => str.replace(/\{(\w+)\}/g, (_, k) => (v[k] === undefined ? '' : String(v[k])));
  const plural = (n, [one, many]) => fill(n > 1 ? many : one, { n });
  const money = (cents, currency) =>
    new Intl.NumberFormat(T.locale, {
      style: 'currency',
      currency: currency || 'EUR',
      maximumFractionDigits: cents % 100 ? 2 : 0,
    }).format(cents / 100);
  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs))
      if (v !== null && v !== undefined && v !== false) node.setAttribute(k, v);
    for (const child of children.flat())
      if (child !== null && child !== undefined && child !== false)
        node.append(typeof child === 'string' ? document.createTextNode(child) : child);
    return node;
  };

  /** What the address asks, as the form and the API read it. */
  // The regions the home page names, read by understand.js: a known name gives its area, any other text none.
  const U = window.AkosteUnderstand;
  function regionOf(text) {
    const said = U && text ? U.placeOf(String(text), T.lang) : null;
    return said && said.region ? { region: said.region, area: said.area } : null;
  }
  // A region of France is searched by its ISO 3166-2 code: the listings whose address's postal code is in it, not a box of the map.
  const codeOf = q => (q.region && U && U.regionCode(q.region)) || null;

  function asked() {
    const p = new URLSearchParams(location.search);
    // A region the home page names (Bretagne, the Alps) is searched as its area, and said by its name.
    const named = regionOf(p.get('region'));
    const area = AREA.every(k => p.get(k))
      ? Object.fromEntries(AREA.map(k => [k, p.get(k)]))
      : named
        ? named.area
        : null;
    const list = k => (p.get(k) || '').split(',').filter(Boolean);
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
      minRating: RATINGS.includes(p.get('minRating')) ? p.get('minRating') : '',
      deals: p.get('deals') === 'true',
      writtenIn: LANGUAGES.includes(p.get('writtenIn')) ? p.get('writtenIn') : '',
      venues: p.get('venues') === 'true',
      amenities: list('amenities'),
      settings: list('settings'),
      kind: KINDS.includes(p.get('kind')) ? p.get('kind') : 'all',
      sort: SORTS.includes(p.get('sort')) ? p.get('sort') : 'default',
      radius: RADII.includes(p.get('radius')) ? p.get('radius') : '',
      travel: JOURNEYS.includes(p.get('travel')) ? p.get('travel') : '',
      flexible: Boolean(p.get('from') || p.get('to') || p.get('nights')),
      from: p.get('from') || '',
      to: p.get('to') || '',
      nights: Number.parseInt(p.get('nights') || '', 10) || 0,
    };
  }

  // The quick filters (instant booking, flexible cancellation, verified, a lowest rating) are the API's own parameters, and the
  // same in the page's address; a hotel's rooms answer none of them, so a search that asks one shows the homes alone.
  // A deal (a discount on the stay) and the language a listing is written in are the same kind: the homes' alone, in the address.
  const RATINGS = ['4', '4.5'];
  const LANGUAGES = ['fr', 'en', 'es', 'de', 'it', 'pt', 'nl'];
  const quickOnes = q => [q.instant, q.flexibleCancellation, q.verified, q.minRating, q.deals, q.writtenIn];
  function quick(q, p) {
    if (q.instant) p.set('instant', 'true');
    if (q.flexibleCancellation) p.set('cancellation', 'flexible');
    if (q.verified) p.set('verified', 'true');
    if (q.minRating) p.set('minRating', q.minRating);
    if (q.deals) p.set('deals', 'true');
    if (q.writtenIn) p.set('writtenIn', q.writtenIn);
  }

  /** The address of a search: only what differs from the defaults, the API's own parameter kept (where it is heard). */
  function addressOf(q) {
    const p = new URLSearchParams();
    if (S.override) p.set('api', S.override);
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

  function show(q) {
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
      for (const box of form.querySelectorAll(`input[name="${k}"]`)) box.checked = q[k].includes(box.value);
    F.kind.value = q.kind;
    F.sort.value = q.sort;
    F.radius.value = q.travel || q.radius;
    F.flexible.checked = q.flexible;
    F.from.value = q.from;
    F.to.value = q.to;
    F.nights.value = q.nights ? String(q.nights) : '';
    flexibleShown(q.flexible);
    // The map's own zone is said as such; a region is its name, not a zone.
    document.getElementById('area-note').hidden = !q.area || Boolean(q.region);
    document.getElementById('clear-area').hidden = !q.city;
    const chosen = q.amenities.length + q.settings.length + [q.pets, q.free, ...quickOnes(q)].filter(Boolean).length;
    document.getElementById('filters-count').textContent = chosen ? ` (${chosen})` : '';
  }

  function read(area = null) {
    const checked = k => [...form.querySelectorAll(`input[name="${k}"]:checked`)].map(b => b.value);
    // A region typed or kept in the destination is its area, unless the map was moved to another one.
    const named = regionOf(F.city.value);
    const region = named && (!area || AREA.every(k => area[k] === named.area[k])) ? named : null;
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
      flexible: F.flexible.checked,
      from: F.flexible.checked ? F.from.value : '',
      to: F.flexible.checked ? F.to.value : '',
      nights: F.flexible.checked ? Number.parseInt(F.nights.value, 10) || 0 : 0,
      ...(F.flexible.checked ? { checkIn: '', checkOut: '' } : {}),
    };
  }

  /** The exact dates, or the period and its nights: one pair of fields is shown, the other hidden. */
  function flexibleShown(on) {
    for (const node of form.querySelectorAll('[data-exact]')) node.hidden = on;
    for (const node of form.querySelectorAll('[data-flexible]')) node.hidden = !on;
  }

  function say(text, kind = '') {
    status.textContent = text;
    status.className = `search-status ${kind}`.trim();
    status.hidden = !text;
  }

  // The API names a refused search in its message; the page says it in its words where it knows the rule.
  function refusal(r) {
    const name = r && r.data && r.data.error;
    if (name && T.errors[name]) return T.errors[name];
    if (r && r.status === 0) return T.network;
    return fill(T.failed, { why: (r && r.data && r.data.message) || (r && r.status) || '?' });
  }

  /** What the page can tell before asking: the rules of a search the form breaks, in the page's words. */
  function wrong(q) {
    if (!q.city && !q.area) return T.needPlace;
    if (!!q.checkIn !== !!q.checkOut) return T.errors.DatesNotPaired;
    if (q.checkIn && q.checkOut && q.checkOut <= q.checkIn) return T.errors.NoNight;
    if (q.maxPrice && !(Number(q.maxPrice) > 0)) return T.errors.InvalidMaxPrice;
    if (q.flexible) {
      if (!q.from || !q.to) return T.periodNeeded;
      if (!(q.nights >= 1 && q.nights <= 30)) return T.nightsNeeded;
      const span = daysBetween(q.from, q.to);
      if (span < q.nights || span > MAX_PERIOD) return fill(T.periodTooLong, { max: MAX_PERIOD });
    }
    return null;
  }

  // The API knows a city by its own name: a city said in the reader's language is asked by that name, as on the home page.
  const norm = s =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  const API_CITY = { lisbonne: 'Lisbon', seville: 'Seville', barcelone: 'Barcelona', londres: 'London', bruxelles: 'Brussels', geneve: 'Geneva' }; // prettier-ignore
  const apiCity = city => API_CITY[norm(city)] || city;
  // And back: a city the API names is shown in the reader's language, on the cards and in the title.
  const READER_CITY = { fr: { Lisbon: 'Lisbonne', Seville: 'Séville', Barcelona: 'Barcelone', London: 'Londres', Brussels: 'Bruxelles', Geneva: 'Genève' } }; // prettier-ignore
  const shownCity = city => (READER_CITY[T.lang] && READER_CITY[T.lang][city]) || city;

  function place(q) {
    if (codeOf(q)) return { region: codeOf(q) };
    return q.area ? { ...q.area } : { city: apiCity(q.city) };
  }

  /** A day `days` after `day`, both YYYY-MM-DD: the API's dates are days, never instants. */
  function addDays(day, days) {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }
  const daysBetween = (from, to) =>
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

  /** The area `km` around a point, as the API reads an area (its four edges, inside the map). */
  function areaAround({ latitude, longitude }, km) {
    const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
    const r = v => String(Math.round(v * 1e6) / 1e6);
    const dLat = km / 111.195;
    const dLon = km / (111.195 * Math.max(Math.cos((latitude * Math.PI) / 180), 0.01));
    return {
      south: r(clamp(latitude - dLat, -90, 90)),
      west: r(clamp(longitude - dLon, -180, 180)),
      north: r(clamp(latitude + dLat, -90, 90)),
      east: r(clamp(longitude + dLon, -180, 180)),
    };
  }

  /** The stays of `nights` nights inside the runs of free nights, the earliest first, each after the last one ends. */
  function windowsOf(calendar, nights) {
    const found = [];
    let run = [];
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
  const citiesOf = text =>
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
  const points = new Map();
  const keyOf = city => norm(city);
  async function pointOf(city) {
    if (!points.has(keyOf(city)))
      points.set(keyOf(city), window.AkostePlaces ? window.AkostePlaces.point(city, T.lang) : null);
    return points.get(keyOf(city));
  }

  // ---- The destination suggests towns as one types (a combobox): the town being typed is the text after the last comma. ----
  const suggestions = document.getElementById('city-suggestions');
  let offered = [];
  let active = -1;
  let typing = 0;
  let timer = null;
  const closeSuggestions = () => {
    offered = [];
    active = -1;
    suggestions.replaceChildren();
    suggestions.hidden = true;
    F.city.setAttribute('aria-expanded', 'false');
    F.city.removeAttribute('aria-activedescendant');
  };
  const typed = () => {
    const parts = F.city.value.split(',');
    return parts[parts.length - 1].trim();
  };
  function pick(index) {
    const town = offered[index];
    if (!town) return;
    const parts = F.city.value.split(',');
    parts[parts.length - 1] = parts.length > 1 ? ` ${town.name}` : town.name;
    F.city.value = parts.join(',');
    if (!town.area)
      points.set(keyOf(apiCity(town.name)), Promise.resolve({ latitude: town.latitude, longitude: town.longitude }));
    closeSuggestions();
    F.city.focus();
  }
  function highlight(index) {
    active = index;
    [...suggestions.children].forEach((option, i) => option.setAttribute('aria-selected', String(i === index)));
    if (index >= 0) F.city.setAttribute('aria-activedescendant', `city-option-${index}`);
    else F.city.removeAttribute('aria-activedescendant');
  }
  async function suggest() {
    const text = typed();
    const mine = ++typing;
    // A region or a département of France ("Fin", "29") is proposed first, when the destination is one place, not a list of towns.
    if (text.length < 2) return closeSuggestions();
    const areas =
      U && !F.city.value.includes(',')
        ? U.areasLike(text, T.lang).map(label => ({ name: label, label, area: true }))
        : [];
    const found = window.AkostePlaces ? await window.AkostePlaces.suggest(text, T.lang) : [];
    if (mine !== typing || document.activeElement !== F.city) return;
    const towns = [...areas, ...found].slice(0, 6);
    if (!towns.length) return closeSuggestions();
    offered = towns;
    active = -1;
    suggestions.replaceChildren(
      ...towns.map((town, i) => {
        const option = el('li', { id: `city-option-${i}`, role: 'option', 'aria-selected': 'false' }, town.label);
        // Picked on the press, before the field loses its focus.
        option.addEventListener('mousedown', event => {
          event.preventDefault();
          pick(i);
        });
        return option;
      }),
    );
    suggestions.hidden = false;
    F.city.setAttribute('aria-expanded', 'true');
  }
  F.city.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(suggest, 250);
  });
  F.city.addEventListener('keydown', event => {
    if (suggestions.hidden) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      highlight((active + 1) % offered.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      highlight(active <= 0 ? offered.length - 1 : active - 1);
    } else if (event.key === 'Enter' && active >= 0) {
      event.preventDefault();
      pick(active);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeSuggestions();
    }
  });
  F.city.addEventListener('blur', () => setTimeout(closeSuggestions, 100));

  async function homes(q) {
    // A journey starts from the town's point: the API looks as far as it could go, and keeps what it reaches in time.
    const from = q.journeyFrom
      ? (({ mode, minutes }) => ({
          travelFrom: `${q.journeyFrom.latitude},${q.journeyFrom.longitude}`,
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

  async function rooms(q) {
    // A hotel's address has no postal code yet: its rooms are not in a region's search.
    if (codeOf(q) && !q.around) return { status: 200, data: [] };
    // A hotel's rooms are searched for nights (GET /room-types requires from and to): without dates, none is asked for, and the
    // page says to add them.
    if (!q.checkIn || !q.checkOut) return { status: 200, data: [] };
    const p = new URLSearchParams({ ...(q.around || place(q)), guests: String(q.guests) });
    p.set('from', q.checkIn);
    p.set('to', q.checkOut);
    return get(`/room-types?${p}`);
  }

  const stayOf = q =>
    q.checkIn && q.checkOut
      ? `checkIn=${encodeURIComponent(q.checkIn)}&checkOut=${encodeURIComponent(q.checkOut)}&guests=${q.guests}`
      : `guests=${q.guests}`;
  const lead = () => (S.keep ? `${S.keep}&` : '?');
  // A day of a stay in few words: in figures in French (« 18/12/2026 », ADR 185), "18 Dec" in English.
  const shortDay = day => S.figures(day, T.locale, { day: 'numeric', month: 'short' });
  const nightsOf = q =>
    q.checkIn && q.checkOut ? Math.round((Date.parse(q.checkOut) - Date.parse(q.checkIn)) / 86400000) : 0;

  function cover(url, scene) {
    if (url) return el('img', { src: url, alt: '', loading: 'lazy', class: 'cover-photo' });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#sc-${scene}`);
    svg.append(use);
    return svg;
  }

  function homeCard(l, total, q, windows = null) {
    const href = `../listing/${lead()}${stayOf(q)}#${encodeURIComponent(l.id)}`;
    const scene = ['sea', 'mount', 'city', 'field'][(l.id.charCodeAt(0) || 0) % 4];
    const rating =
      l.rating && l.rating.count
        ? el(
            'span',
            { class: 'rate' },
            l.rating.overall.toLocaleString(T.locale, { maximumFractionDigits: 1 }),
            el('span', { class: 'muted' }, ` (${l.rating.count})`),
          )
        : null;
    const price = el('div', { class: 'price tabular' });
    if (l.free) price.append(el('b', {}, T.freeW));
    else price.append(el('b', {}, money(l.nightlyPrice, l.currency)), ' ', el('span', { class: 'muted' }, T.aNight));
    if (total)
      price.append(
        el(
          'span',
          { class: 'total' },
          fill(T.total, {
            total: money(total.total, total.currency || l.currency),
            nights: plural(total.nights, T.nights),
          }),
        ),
      );
    const free =
      windows &&
      el(
        'ul',
        { class: 'windows', 'aria-label': T.freeDates },
        windows.map(w =>
          el(
            'li',
            {},
            el(
              'a',
              { href: `../listing/${lead()}${stayOf({ ...q, ...w })}#${encodeURIComponent(l.id)}` },
              fill(T.window, { from: shortDay(w.checkIn), to: shortDay(w.checkOut) }),
              w.total !== undefined ? el('b', {}, ` · ${money(w.total, w.currency || l.currency)}`) : null,
            ),
          ),
        ),
      );
    const badges = [
      l.example ? el('span', { class: 'badge' }, T.exampleW) : null,
      l.verified ? el('span', { class: 'badge verified' }, T.verifiedW) : null,
    ];
    const body = [
      el('div', { class: 'cover' }, cover(l.photos && l.photos[0] && l.photos[0].url, scene), ...badges),
      el('div', { class: 'row' }, el('h3', {}, l.title), rating),
      el(
        'div',
        { class: 'sub' },
        [
          shownCity(l.city),
          plural(l.capacity, T.guests),
          typeof l.travelMinutes === 'number' && q.travel
            ? fill(l.travelEstimated ? T.journeyAbout : T.journeyAway, {
                minutes: l.travelMinutes,
                mode: T.modes[journeyOf(q.travel).mode],
              })
            : '',
        ]
          .filter(Boolean)
          .join(' · '),
      ),
      price,
    ];
    const way = q.travel && typeof l.travelMinutes === 'number' ? journeyNote(l) : null;
    // A card with free dates or a journey holds links of its own: the card is no link itself, its title is.
    const node =
      windows || way
        ? el(
            'li',
            {},
            el('div', { class: 'card flexible-card' }, el('a', { class: 'card-link', href }, ...body), free, way),
          )
        : el('li', {}, el('a', { class: 'card', href }, ...body));
    return {
      node,
      price:
        windows && windows[0] && windows[0].total !== undefined
          ? windows[0].total
          : total
            ? total.total
            : l.free
              ? 0
              : l.nightlyPrice * Math.max(1, nightsOf(q)),
      pin: l.location && {
        id: l.id,
        ...l.location,
        label: S.esc(l.title),
        href,
        price: l.free ? T.freeW : money(l.nightlyPrice, l.currency),
        amount: l.nightlyPrice,
      },
    };
  }

  function roomCard(t, q) {
    const n = Math.ceil(q.guests / t.capacity);
    const href = `../room/${lead()}${stayOf(q)}&rooms=${n}#${encodeURIComponent(t.establishmentId)}/${encodeURIComponent(t.id)}`;
    const nights = nightsOf(q);
    const price = el(
      'div',
      { class: 'price tabular' },
      el('b', {}, money(t.nightlyPrice, t.currency)),
      ' ',
      el('span', { class: 'muted' }, T.aRoom),
    );
    if (nights)
      price.append(
        el(
          'span',
          { class: 'total' },
          fill(T.roomsTotal, {
            rooms: plural(n, T.rooms),
            total: money(t.nightlyPrice * n * nights, t.currency),
            nights: plural(nights, T.nights),
          }),
        ),
      );
    return {
      node: el(
        'li',
        {},
        el(
          'a',
          { class: 'card room-card', href },
          el('div', { class: 'cover' }, cover(t.coverPhotoUrl, 'city'), el('span', { class: 'badge' }, T.hotelW)),
          el('div', { class: 'row' }, el('h3', {}, t.name)),
          el('div', { class: 'sub' }, `${t.establishmentName} · ${shownCity(t.city)}`),
          price,
          el('div', { class: 'sub' }, plural(t.freeUnits, T.freeRooms)),
        ),
      ),
      price: t.nightlyPrice * n * Math.max(1, nights),
      pin: t.location && {
        id: t.id,
        ...t.location,
        label: `${S.esc(t.name)} · ${S.esc(t.establishmentName)}`,
        href,
        price: money(t.nightlyPrice, t.currency),
        amount: t.nightlyPrice,
      },
    };
  }

  async function search(q) {
    const mine = ++run;
    cards.replaceChildren();
    mapBox.hidden = true;
    if (!S.api && !S.demo) return void say(T.prelaunch, 'info');
    if (!q.city && !q.area) {
      title.textContent = T.start;
      return void say(T.needPlace, 'info');
    }
    title.textContent = T.searching;
    say('');
    cards.setAttribute('aria-busy', 'true');
    // Several towns, separated by commas: each searched, their results one from each in turn, each once.
    const towns = q.area ? [null] : citiesOf(q.city);
    // Around a town: its point, then the area around it, doubled twice at most while nothing is found anywhere.
    let km = q.area || !q.radius ? 0 : Number(q.radius);
    const journey = !q.area && !q.flexible && q.travel ? journeyOf(q.travel) : null;
    let missing = [];
    let points = towns.map(() => null);
    if (km || journey) {
      points = await Promise.all(towns.map(town => pointOf(apiCity(town))));
      if (mine !== run) return;
      missing = towns.filter((_, i) => !points[i]);
      if (missing.length === towns.length) {
        cards.removeAttribute('aria-busy');
        title.textContent = T.refusedTitle;
        return void say(fill(T.placeNotFound, { city: missing.join(', ') }), 'error');
      }
    }
    const searched = towns
      .map((town, i) => ({ town, point: points[i] }))
      .filter(each => !(km || journey) || each.point);
    const both = async a =>
      Promise.all([
        a.kind === 'hotels' ? { status: 200, data: [] } : homes(a),
        a.kind === 'homes' ||
        a.flexible ||
        a.venues ||
        a.free ||
        a.pets ||
        a.journeyFrom ||
        a.amenities.length ||
        a.settings.length ||
        quickOnes(a).some(Boolean)
          ? { status: 200, data: [] }
          : rooms(a),
      ]);
    const askedOf = each =>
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
    const found = ([x, y]) => (Array.isArray(x.data) && x.data.length) || (Array.isArray(y.data) && y.data.length);
    for (let step = 0; km && step < 2 && !answers.some(found) && km < MAX_RADIUS; step++) {
      km = Math.min(km * 2, MAX_RADIUS);
      answers = await all();
      if (mine !== run) return;
    }
    cards.removeAttribute('aria-busy');
    // Every town refused for the same reason: the API's refusal is the search's.
    const refused = answers.find(([x]) => x.status !== 200);
    if (refused && answers.every(([x]) => x.status !== 200)) {
      title.textContent = T.refusedTitle;
      return void say(refusal(refused[0]), 'error');
    }
    const interleave = lists => {
      const seen = new Set();
      const out = [];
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
    const rows = x => (x.status === 200 && Array.isArray(x.data) ? x.data : []);
    const list = interleave(answers.map(([x]) => rows(x)));
    const maxCents = q.maxPrice ? Number(q.maxPrice) * 100 : Infinity;
    const types = interleave(answers.map(([, y]) => rows(y))).filter(
      t => Math.ceil(q.guests / t.capacity) <= Math.min(10, t.freeUnits) && t.nightlyPrice <= maxCents,
    );
    let windows = list.map(() => null);
    let flexibleList = list;
    if (q.flexible) {
      const candidates = list.filter(l => !l.example).slice(0, MAX_FLEXIBLE);
      const found = await Promise.all(
        candidates.map(async l => {
          const c = await get(
            `/listings/${encodeURIComponent(l.id)}/calendar?from=${encodeURIComponent(q.from)}&to=${encodeURIComponent(q.to)}`,
          );
          if (c.status !== 200 || !Array.isArray(c.data)) return null;
          const priced = [];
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
      flexibleList = candidates.filter((_, i) => found[i]);
      windows = found.filter(Boolean);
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
        .sort((a, b) => a.c.price - b.c.price || a.i - b.i)
        .map(x => x.c);
    const named = searched
      .filter(each => each.town)
      .map(each => shownCity(apiCity(each.town)))
      .join(', ');
    const where = q.region
      ? U.regionIn(q.region, T.lang)
      : q.area
        ? T.inArea
        : journey
          ? fill(T.journey, { minutes: journey.minutes, mode: T.modes[journey.mode], city: named })
          : km
            ? fill(T.around, { km, city: named })
            : fill(T.inCity, { city: named });
    const widened = km && km > Number(q.radius) ? fill(T.widened, { from: q.radius, km }) : '';
    const unknown = missing.length ? fill(T.placeNotFound, { city: missing.join(', ') }) : '';
    const period = q.flexible
      ? fill(T.period, { nights: plural(q.nights, T.nights), from: shortDay(q.from), to: shortDay(q.to) })
      : '';
    // The SNCF's timetable is open data under the ODbL: a journey worked out from it says so.
    const source =
      journey && journey.mode === 'transit'
        ? T.trainSource
        : journey && list.some(l => l.travelEstimated)
          ? T.estimated
          : '';
    if (!shown.length) {
      title.textContent = fill(T.noneTitle, { where });
      say(
        [
          unknown,
          widened,
          source,
          q.flexible ? T.noneFlexible : T.noneBody,
          !q.flexible && !(q.checkIn && q.checkOut) ? T.addDates : '',
        ]
          .filter(Boolean)
          .join(' '),
        'info',
      );
    } else {
      title.textContent = fill(T.found, { found: plural(shown.length, T.places), where });
      const notes = [
        unknown,
        widened,
        period,
        source,
        !q.flexible && !(q.checkIn && q.checkOut) ? T.addDates : '',
      ].filter(Boolean);
      if (notes.length) say(notes.join(' '), 'info');
    }
    cards.replaceChildren(...shown.map(c => c.node));
    const pins = shown.map(c => c.pin).filter(Boolean);
    if (window.AkosteMap && (pins.length || q.area)) {
      mapBox.hidden = false;
      window.AkosteMap.results(mapBox, pins, area => go({ ...read(area), city: q.city }));
    }
  }

  function go(q, replace = false) {
    const to = addressOf(q);
    if (replace) history.replaceState(null, '', to);
    else history.pushState(null, '', to);
    show(q);
    return search(q);
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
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
    go(q);
  });
  F.sort.addEventListener('change', () => go({ ...read(asked().area) }, true));
  F.kind.addEventListener('change', () => go({ ...read(asked().area) }, true));
  document.getElementById('clear-area').addEventListener('click', () => go(read(null)));
  F.flexible.addEventListener('change', () => flexibleShown(F.flexible.checked));
  F.from.addEventListener('change', () => {
    if (F.from.value) F.to.min = F.from.value;
  });
  F.checkIn.addEventListener('change', () => {
    if (F.checkIn.value) F.checkOut.min = F.checkIn.value;
  });
  window.addEventListener('popstate', () => {
    const q = asked();
    show(q);
    search(q);
  });

  const today = new Date().toISOString().slice(0, 10);
  F.checkIn.min = today;
  F.checkOut.min = today;
  F.from.min = today;
  F.to.min = today;
  const first = asked();
  show(first);
  search(first);
})();
