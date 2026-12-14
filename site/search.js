// The search page (site/search/, site/en/search/): the homes and the hotels' rooms of a place, for a stay, read from the
// API — GET /listings for the homes (the city or the map's area, the dates, the guests and the filters), GET /room-types
// for the rooms — with each home's total for the stay (GET /listings/{id}/price), on cards and on a map whose "search this
// area" searches the rectangle it shows. What is asked is the page's address, so a search can be shared, kept and gone
// back to. A refusal is the name of the rule, in the page's words. The cards are built from text, never from markup.
(() => {
  'use strict';
  const S = window.OpenStay;
  const T = window.OPENSTAY_SEARCH;
  const form = document.getElementById('search-form');
  const F = form.elements;
  const status = document.getElementById('search-status');
  const title = document.getElementById('results-title');
  const cards = document.getElementById('results');
  const mapBox = document.getElementById('results-map');
  const AREA = ['south', 'west', 'north', 'east'];
  const KINDS = ['all', 'homes', 'hotels'];
  const SORTS = ['default', 'rating', 'price'];
  const LIST = ['amenities', 'settings'];
  let run = 0;
  /** A read of the API in the page's language; a network that fails is an answer too (status 0). */
  const get = path => S.call(path, { language: T.lang }).catch(() => ({ status: 0, data: null }));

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
  function asked() {
    const p = new URLSearchParams(location.search);
    const area = AREA.every(k => p.get(k)) ? Object.fromEntries(AREA.map(k => [k, p.get(k)])) : null;
    const list = k => (p.get(k) || '').split(',').filter(Boolean);
    return {
      city: (p.get('city') || '').trim(),
      area,
      checkIn: p.get('checkIn') || '',
      checkOut: p.get('checkOut') || '',
      guests: Math.max(1, Number.parseInt(p.get('guests') || '2', 10) || 2),
      maxPrice: p.get('maxPrice') || '',
      pets: p.get('pets') === 'true',
      free: p.get('free') === 'true',
      venues: p.get('venues') === 'true',
      amenities: list('amenities'),
      settings: list('settings'),
      kind: KINDS.includes(p.get('kind')) ? p.get('kind') : 'all',
      sort: SORTS.includes(p.get('sort')) ? p.get('sort') : 'default',
    };
  }

  /** The address of a search: only what differs from the defaults, the API's own parameter kept. */
  function addressOf(q) {
    const p = new URLSearchParams();
    const api = S.params && S.params.get('api');
    if (api) p.set('api', api);
    if (q.area) for (const k of AREA) p.set(k, q.area[k]);
    else if (q.city) p.set('city', q.city);
    if (q.checkIn) p.set('checkIn', q.checkIn);
    if (q.checkOut) p.set('checkOut', q.checkOut);
    p.set('guests', String(q.guests));
    if (q.maxPrice) p.set('maxPrice', q.maxPrice);
    if (q.pets) p.set('pets', 'true');
    if (q.free) p.set('free', 'true');
    if (q.venues) p.set('venues', 'true');
    for (const k of LIST) if (q[k].length) p.set(k, q[k].join(','));
    if (q.kind !== 'all') p.set('kind', q.kind);
    if (q.sort !== 'default') p.set('sort', q.sort);
    return `${location.pathname}?${p}`;
  }

  function show(q) {
    F.city.value = q.city;
    F.checkIn.value = q.checkIn;
    F.checkOut.value = q.checkOut;
    F.guests.value = String(q.guests);
    F.maxPrice.value = q.maxPrice;
    F.pets.checked = q.pets;
    F.free.checked = q.free;
    for (const k of LIST)
      for (const box of form.querySelectorAll(`input[name="${k}"]`)) box.checked = q[k].includes(box.value);
    F.kind.value = q.kind;
    F.sort.value = q.sort;
    document.getElementById('area-note').hidden = !q.area;
    const chosen = q.amenities.length + q.settings.length + (q.pets ? 1 : 0) + (q.free ? 1 : 0);
    document.getElementById('filters-count').textContent = chosen ? ` (${chosen})` : '';
  }

  function read(area = null) {
    const checked = k => [...form.querySelectorAll(`input[name="${k}"]:checked`)].map(b => b.value);
    return {
      city: F.city.value.trim(),
      area,
      checkIn: F.checkIn.value,
      checkOut: F.checkOut.value,
      guests: Math.max(1, Number.parseInt(F.guests.value, 10) || 1),
      maxPrice: F.maxPrice.value.trim().replace(',', '.'),
      pets: F.pets.checked,
      free: F.free.checked,
      // The event venues are asked from the address (the home page's « Trouver un lieu »), and kept while the search changes.
      venues: asked().venues,
      amenities: checked('amenities'),
      settings: checked('settings'),
      kind: F.kind.value,
      sort: F.sort.value,
    };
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
    return q.area ? { ...q.area } : { city: apiCity(q.city) };
  }

  async function homes(q) {
    const p = new URLSearchParams({ ...place(q), guests: String(q.guests) });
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
    if (q.venues) p.set('venues', 'true');
    for (const k of LIST) if (q[k].length) p.set(k, q[k].join(','));
    if (q.sort === 'rating') p.set('sort', 'rating');
    return get(`/listings?${p}`);
  }

  async function rooms(q) {
    const p = new URLSearchParams({ ...place(q), guests: String(q.guests) });
    if (q.checkIn || q.checkOut) {
      p.set('from', q.checkIn);
      p.set('to', q.checkOut);
    }
    return get(`/room-types?${p}`);
  }

  const stayOf = q =>
    q.checkIn && q.checkOut
      ? `checkIn=${encodeURIComponent(q.checkIn)}&checkOut=${encodeURIComponent(q.checkOut)}&guests=${q.guests}`
      : `guests=${q.guests}`;
  const lead = () => (S.keep ? `${S.keep}&` : '?');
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

  function homeCard(l, total, q) {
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
    const badges = [
      l.example ? el('span', { class: 'badge' }, T.exampleW) : null,
      l.verified ? el('span', { class: 'badge verified' }, T.verifiedW) : null,
    ];
    return {
      node: el(
        'li',
        {},
        el(
          'a',
          { class: 'card', href },
          el('div', { class: 'cover' }, cover(l.photos && l.photos[0] && l.photos[0].url, scene), ...badges),
          el('div', { class: 'row' }, el('h3', {}, l.title), rating),
          el('div', { class: 'sub' }, [shownCity(l.city), plural(l.capacity, T.guests)].filter(Boolean).join(' · ')),
          price,
        ),
      ),
      price: total ? total.total : l.free ? 0 : l.nightlyPrice * Math.max(1, nightsOf(q)),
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
    const [h, r] = await Promise.all([
      q.kind === 'hotels' ? { status: 200, data: [] } : homes(q),
      q.kind === 'homes' || q.venues || q.free || q.pets || q.amenities.length || q.settings.length
        ? { status: 200, data: [] }
        : rooms(q),
    ]);
    if (mine !== run) return;
    cards.removeAttribute('aria-busy');
    if (h.status !== 200) {
      title.textContent = T.refusedTitle;
      return void say(refusal(h), 'error');
    }
    const list = Array.isArray(h.data) ? h.data : [];
    const maxCents = q.maxPrice ? Number(q.maxPrice) * 100 : Infinity;
    const types = (r.status === 200 && Array.isArray(r.data) ? r.data : []).filter(
      t => Math.ceil(q.guests / t.capacity) <= Math.min(10, t.freeUnits) && t.nightlyPrice <= maxCents,
    );
    const totals =
      q.checkIn && q.checkOut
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
    let shown = [...list.map((l, i) => homeCard(l, totals[i], q)), ...types.map(t => roomCard(t, q))];
    if (q.sort === 'price')
      shown = shown
        .map((c, i) => ({ c, i }))
        .sort((a, b) => a.c.price - b.c.price || a.i - b.i)
        .map(x => x.c);
    const where = q.area ? T.inArea : fill(T.inCity, { city: shownCity(q.city) });
    if (!shown.length) {
      title.textContent = fill(T.noneTitle, { where });
      say(T.noneBody, 'info');
    } else {
      title.textContent = fill(T.found, { found: plural(shown.length, T.places), where });
      if (!(q.checkIn && q.checkOut)) say(T.addDates, 'info');
    }
    cards.replaceChildren(...shown.map(c => c.node));
    const pins = shown.map(c => c.pin).filter(Boolean);
    if (window.OpenStayMap && (pins.length || q.area)) {
      mapBox.hidden = false;
      window.OpenStayMap.results(mapBox, pins, area => go({ ...read(area), city: q.city }));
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
      (q.city ? (q.checkIn ? F.checkOut : F.checkIn) : F.city).focus();
      return;
    }
    go(q);
  });
  F.sort.addEventListener('change', () => go({ ...read(asked().area) }, true));
  F.kind.addEventListener('change', () => go({ ...read(asked().area) }, true));
  document.getElementById('clear-area').addEventListener('click', () => go(read(null)));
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
  const first = asked();
  show(first);
  search(first);
})();
