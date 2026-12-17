// The explore page (site/explore/, site/en/explore/): the experiences around a place, for a traveller — what to do, where, when.
// The place the person types is turned into a point by the maps' finder (AkosteMap.locate, OpenStreetMap's Nominatim), then the
// published experiences around it are read from the API (GET /experiences: the point, a radius, a category, the days, free only, a
// highest price per adult in a currency, a cursor), the nearest first, page after page with « résultats suivants ». What is asked
// is the page's address, so a search can be shared, kept and gone back to; the point found is kept in it too, so that going back
// asks nobody again. A refusal is the name of the rule, in the page's words. The cards are built from text, never from markup:
// an organiser's title stays text.
(() => {
  'use strict';
  const S = window.Akoste;
  const T = window.AKOSTE_EXPLORE;
  const form = document.getElementById('explore-form');
  const F = form.elements;
  const status = document.getElementById('explore-status');
  const title = document.getElementById('results-title');
  const cards = document.getElementById('results');
  const more = document.getElementById('more');
  const CATEGORIES = Object.keys(T.categories);
  const CURRENCIES = ['EUR', 'CHF', 'GBP', 'JPY'];
  let run = 0;
  let cursor = null;

  const fill = (str, v) => str.replace(/\{(\w+)\}/g, (_, k) => (v[k] === undefined ? '' : String(v[k])));
  const digits = currency => new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits; // prettier-ignore
  const money = (minor, currency) =>
    new Intl.NumberFormat(T.locale, {
      style: 'currency',
      currency: currency || 'EUR',
      maximumFractionDigits: minor % 10 ** digits(currency || 'EUR') ? undefined : 0,
    }).format(minor / 10 ** digits(currency || 'EUR'));
  const country = code => {
    try {
      return new Intl.DisplayNames([T.locale], { type: 'region' }).of(code) || code;
    } catch {
      return code;
    }
  };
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
    const lat = p.get('lat');
    const lng = p.get('lng');
    return {
      place: (p.get('place') || '').trim(),
      point: lat && lng ? { lat, lng } : null,
      from: p.get('from') || '',
      to: p.get('to') || '',
      radiusKm: p.get('radiusKm') || '',
      category: CATEGORIES.includes(p.get('category')) ? p.get('category') : '',
      free: p.get('free') === 'true',
      maxPrice: p.get('maxPrice') || '',
      currency: CURRENCIES.includes(p.get('currency')) ? p.get('currency') : 'EUR',
    };
  }

  /** The address of a search: only what differs from the defaults, the API's own parameter kept. */
  function addressOf(q) {
    const p = new URLSearchParams();
    const api = S.params && S.params.get('api');
    if (api) p.set('api', api);
    if (q.place) p.set('place', q.place);
    if (q.point) {
      p.set('lat', q.point.lat);
      p.set('lng', q.point.lng);
    }
    for (const k of ['from', 'to', 'radiusKm', 'category', 'maxPrice']) if (q[k]) p.set(k, q[k]);
    if (q.free) p.set('free', 'true');
    if (q.maxPrice && q.currency !== 'EUR') p.set('currency', q.currency);
    return `${location.pathname}?${p}`;
  }

  function show(q) {
    F.place.value = q.place;
    F.from.value = q.from;
    F.to.value = q.to;
    F.radiusKm.value = q.radiusKm;
    for (const box of form.querySelectorAll('input[name="category"]')) box.checked = box.value === q.category;
    F.free.checked = q.free;
    F.maxPrice.value = q.maxPrice;
    F.currency.value = q.currency;
    const chosen = (q.category ? 1 : 0) + (q.free ? 1 : 0) + (q.maxPrice ? 1 : 0);
    document.getElementById('filters-count').textContent = chosen ? ` (${chosen})` : '';
  }

  function read() {
    const before = asked();
    const place = F.place.value.trim();
    return {
      place,
      // The point found for the same place is kept; another place is found again.
      point: before.point && before.place === place ? before.point : null,
      from: F.from.value,
      to: F.to.value,
      radiusKm: F.radiusKm.value.trim(),
      category: (form.querySelector('input[name="category"]:checked') || {}).value || '',
      free: F.free.checked,
      maxPrice: F.maxPrice.value.trim().replace(',', '.'),
      currency: F.currency.value,
    };
  }

  function say(text, kind = '') {
    status.textContent = text;
    status.className = `search-status ${kind}`.trim();
    status.hidden = !text;
  }

  /** What the page can tell before asking: the rules of a search the form breaks, in the page's words. */
  function wrong(q) {
    if (!q.place && !q.point) return T.needPlace;
    if (!!q.from !== !!q.to) return T.errors.InvalidSearchDates;
    if (q.from && q.to && q.to < q.from) return T.errors.InvalidSearchDates;
    if (q.from && q.to && (Date.parse(q.to) - Date.parse(q.from)) / 86400000 > 31)
      return T.errors.SearchDatesTooFarApart;
    if (q.radiusKm && !(Number(q.radiusKm) > 0 && Number(q.radiusKm) <= 100)) return T.errors.InvalidRadius;
    if (q.maxPrice && !(Number(q.maxPrice) > 0)) return T.errors.InvalidSearchPrice;
    return '';
  }

  // The API names a refused search; the page says it in its words where it knows the rule.
  function refusal(r) {
    const name = r && r.data && r.data.error;
    if (name && T.errors[name]) return T.errors[name];
    if (r && r.status === 0) return T.network;
    return fill(T.failed, { why: name || (r && r.status) || '?' });
  }

  function query(q, after) {
    const p = new URLSearchParams({ lat: q.point.lat, lng: q.point.lng, limit: '12' });
    if (q.radiusKm) p.set('radiusKm', q.radiusKm);
    if (q.category) p.set('category', q.category);
    if (q.from && q.to) {
      p.set('from', q.from);
      p.set('to', q.to);
    }
    if (q.free) p.set('free', 'true');
    if (q.maxPrice) {
      p.set('maxPrice', String(Math.round(Number(q.maxPrice) * 10 ** digits(q.currency))));
      p.set('currency', q.currency);
    }
    if (after) p.set('cursor', after);
    return `/experiences?${p}`;
  }

  function cover(x) {
    if (x.cover && x.cover.url) return el('img', { src: x.cover.url, alt: '', loading: 'lazy', class: 'cover-photo' });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#sc-${['field', 'mount', 'sea', 'city'][(x.id.charCodeAt(0) || 0) % 4]}`);
    svg.append(use);
    return svg;
  }

  /** An experience as a card, as the assistants' results view shows it: what names it, where and how far, how it is attended, when, its price. */
  function card(x) {
    const href = `../experience/${S.keep}#${encodeURIComponent(x.id)}`;
    const km = new Intl.NumberFormat(T.locale, { maximumFractionDigits: 1 }).format(x.distanceKm);
    const price = el('div', { class: 'price tabular' });
    if (!x.price) price.append(el('span', { class: 'muted' }, T.noPrice));
    else if (x.price.free) price.append(el('b', {}, T.free));
    else
      price.append(
        el('b', {}, fill(T.perAdult, { price: money(x.price.perAdult, x.price.currency) })),
        ' ',
        el('span', { class: 'muted' }, `(${T.indicative})`),
      );
    const categories = (x.categories || []).map(c => T.categories[c] || c);
    return el(
      'li',
      { 'data-experience': x.id },
      el(
        'a',
        { class: 'card experience-card', href },
        el(
          'div',
          { class: 'cover' },
          cover(x),
          x.price && x.price.free ? el('span', { class: 'badge' }, T.free) : null,
          el('span', { class: 'badge distance' }, fill(T.distance, { km })),
        ),
        el('div', { class: 'row' }, el('h3', { lang: x.language || null }, x.title)),
        categories.length ? el('div', { class: 'sub' }, categories.join(' · ')) : null,
        el('div', { class: 'sub' }, [x.city, country(x.country)].filter(Boolean).join(', ')),
        el(
          'div',
          { class: 'sub' },
          [T.access[x.accessMode] || x.accessMode, T.schedule[x.schedule] || x.schedule].join(' · '),
        ),
        price,
      ),
    );
  }

  async function search(q, { append = false } = {}) {
    const mine = ++run;
    more.hidden = true;
    if (!append) {
      cards.replaceChildren();
      cursor = null;
    }
    const problem = wrong(q);
    if (problem) {
      title.textContent = '';
      return say(problem, 'error');
    }
    if (!S.api && !S.demo) return say(T.prelaunch, 'notice');
    say(T.searching);
    cards.setAttribute('aria-busy', 'true');
    try {
      if (!q.point) {
        const found = window.AkosteMap ? await window.AkosteMap.locate(q.place) : null;
        if (mine !== run) return;
        if (!found) {
          title.textContent = '';
          return say(fill(T.placeNotFound, { place: q.place }), 'error');
        }
        q.point = { lat: found.latitude.toFixed(5), lng: found.longitude.toFixed(5) };
        history.replaceState(null, '', addressOf(q));
      }
      const r = await S.call(query(q, append ? cursor : null), { language: T.lang }).catch(() => ({ status: 0 }));
      if (mine !== run) return;
      if (r.status !== 200 || !r.data || !Array.isArray(r.data.experiences)) {
        title.textContent = '';
        return say(refusal(r), 'error');
      }
      cursor = r.data.nextCursor || null;
      cards.append(...r.data.experiences.map(card));
      const n = cards.children.length;
      title.textContent = n ? fill(n > 1 ? T.found[1] : T.found[0], { n, place: q.place || T.thisPlace }) : '';
      if (!n) say(fill(T.none, { place: q.place || T.thisPlace }), 'notice');
      else say('');
      more.hidden = !cursor;
    } finally {
      if (mine === run) cards.removeAttribute('aria-busy');
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const q = read();
    history.pushState(null, '', addressOf(q));
    show(q);
    form.querySelector('.search-filters').open = false;
    search(q);
  });
  more.addEventListener('click', () => search(asked(), { append: true }));
  window.addEventListener('popstate', () => {
    const q = asked();
    show(q);
    search(q);
  });

  const first = asked();
  show(first);
  if (first.place || first.point) search(first);
  else say(T.start);
})();
