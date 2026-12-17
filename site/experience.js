// An experience's page (site/experience/#<id>): what its organiser declared (GET /experiences/{id}, in the reader's language),
// as the assistants' preview shows it — its photos in the gallery the listing's page opens full screen, its categories, its
// description, its place on a small map, how it is attended (an external one's booking page opens in a new tab, rel=noopener
// noreferrer), its indicative price, its opening hours, the best times to come and how busy it is then, and its next dates, a
// cancelled one marked (GET /experiences/{id}/occurrences). A signed-in reader who is not on its organiser side may report it
// (POST /experiences/{id}/report), for the reasons a listing is reported for. Its organiser side reads it before it is published,
// as a preview; an administrator reads a suspended one, with the way to reinstate it. The page decides nothing, and an organiser's
// text is put in the page as text, never as markup.
(() => {
  'use strict';
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../login/' });
  const box = document.getElementById('experience');
  const id = decodeURIComponent(location.hash.replace(/^#/, ''));
  const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const DAY = { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' };

  const fill = (str, v) => str.replace(/\{(\w+)\}/g, (_, k) => (v[k] === undefined ? '' : String(v[k])));
  const digits = currency => new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits; // prettier-ignore
  const money = (minor, currency) =>
    new Intl.NumberFormat(T.locale, { style: 'currency', currency }).format(minor / 10 ** digits(currency));
  const country = code => {
    try {
      return new Intl.DisplayNames([T.locale], { type: 'region' }).of(code) || code;
    } catch {
      return code;
    }
  };
  /** A day of the week by name, in the reader's language: 2024-01-01 was a Monday. */
  const dayName = index =>
    new Intl.DateTimeFormat(T.locale, { weekday: 'long', timeZone: 'UTC' }).format(
      new Date(Date.UTC(2024, 0, 1 + index)),
    );
  const monthName = month =>
    new Intl.DateTimeFormat(T.locale, { month: 'long', timeZone: 'UTC' }).format(
      new Date(Date.UTC(2024, month - 1, 1)),
    );
  /** A date or a date and time on the place's clock, as written there: no time zone moves it. */
  const onClock = (text, options) => {
    const date = new Date(`${text.length === 10 ? `${text}T00:00` : text}:00Z`);
    return Number.isNaN(date.getTime())
      ? text
      : new Intl.DateTimeFormat(T.locale, { ...options, timeZone: 'UTC' }).format(date);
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

  if (!S.api) return show('notice', T.prelaunch);
  if (!id) return show('error', T.noId);
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  load();
  window.addEventListener('hashchange', () => location.reload());

  async function load() {
    const auth = S.token.get() || undefined;
    const r = await S.call('/experiences/' + encodeURIComponent(id), { auth, language: T.lang }).catch(() => ({
      status: 0,
    }));
    // A token that is no longer good reads the page as anyone does.
    if (r.status === 401 && auth) return (S.token.clear(), load());
    if (r.status === 404) {
      const here = location.pathname + location.search + location.hash;
      const login = '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(here);
      box.replaceChildren(
        el('p', { class: 'alert error' }, T.notFound, ' ', auth ? null : el('a', { href: login }, T.signInToPreview)),
      );
      return;
    }
    if (r.status !== 200) return box.replaceChildren(el('p', { class: 'alert error' }, T.network));
    const x = r.data;
    document.title = `${x.title || T.untitled} — Akoste`;
    const occurrences = await S.call('/experiences/' + encodeURIComponent(id) + '/occurrences', { auth })
      .then(o => (o.status === 200 && Array.isArray(o.data) ? o.data : null))
      .catch(() => null);
    render(x, occurrences);
    if (x.location && window.AkosteMap)
      window.AkosteMap.place(document.getElementById('place-map'), {
        latitude: x.location.latitude,
        longitude: x.location.longitude,
        withinMetres: 0,
        label: S.esc(x.title || ''),
      });
    if (auth) report(x, auth);
    if (auth && x.suspendedAt) reinstate(x, auth);
  }

  /**
   * The next dates to show: the scheduled ones the experience answered, and, from its full list, the cancelled ones among them,
   * so that a date that was called off says so instead of vanishing (as the assistants' preview does).
   */
  function nextDates(x, all) {
    const next = Array.isArray(x.nextOccurrences) ? x.nextOccurrences : [];
    if (!next.length || !Array.isArray(all)) return next;
    const first = all.findIndex(o => o.id === next[0].id);
    const last = all.findIndex(o => o.id === next[next.length - 1].id);
    if (first < 0 || last < first) return next;
    return all.slice(first, last + 1);
  }

  function when(o) {
    const [startDay, startTime] = String(o.start).split('T');
    const [endDay, endTime] = String(o.end).split('T');
    return startDay === endDay
      ? `${onClock(startDay, DAY)}, ${startTime}–${endTime}`
      : `${onClock(startDay, DAY)}, ${startTime} – ${onClock(endDay, DAY)}, ${endTime}`;
  }

  function crowd(level) {
    const on = { quiet: 1, moderate: 2, busy: 3 }[level] || 0;
    return el(
      'span',
      { class: 'crowd', 'aria-hidden': 'true' },
      [1, 2, 3].map(n => el('i', { class: n <= on ? 'on' : null })),
    );
  }

  function gallery(x) {
    const photos = x.photos || [];
    const title = x.title || T.untitled;
    if (!photos.length)
      return el(
        'div',
        { class: 'cover listing-cover' },
        (() => {
          const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          svg.setAttribute('aria-hidden', 'true');
          const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
          use.setAttribute('href', `#sc-${['field', 'mount', 'sea', 'city'][(x.id.charCodeAt(0) || 0) % 4]}`);
          svg.append(use);
          return svg;
        })(),
      );
    // The links of the gallery open the photos full screen (lightbox.js); without script, each photo.
    return el(
      'div',
      { class: 'gallery' },
      el(
        'a',
        { class: 'gallery-main', href: photos[0].url, target: '_blank', rel: 'noopener' },
        el('img', { src: photos[0].url, alt: title }),
      ),
      photos.length > 1
        ? el(
            'div',
            { class: 'gallery-thumbs' },
            photos
              .slice(1)
              .map(p =>
                el(
                  'a',
                  { href: p.url, target: '_blank', rel: 'noopener', 'aria-label': fill(T.photoOf, { title }) },
                  el('img', { src: p.url, alt: '', loading: 'lazy' }),
                ),
              ),
          )
        : null,
    );
  }

  function render(x, all) {
    const hours = x.openingHours;
    const best = Array.isArray(x.bestTimes) ? x.bestTimes : [];
    const dates = nextDates(x, all);
    const access = x.access;
    const price = x.price;
    const place = x.location;
    const lang = x.language || null;
    const notices = [
      x.suspendedAt ? el('p', { class: 'alert error', role: 'status' }, T.suspended) : null,
      x.suspendedAt ? el('p', { id: 'reinstate', hidden: '' }) : null,
      x.status === 'draft'
        ? el('p', { class: 'alert notice' }, T.preview)
        : x.status !== 'published'
          ? el('p', { class: 'alert notice' }, T.notPublished)
          : null,
    ];
    const main = el(
      'div',
      {},
      el(
        'div',
        { class: 'listing-head' },
        el(
          'div',
          {},
          el('h1', { lang }, x.title || T.untitled),
          el('p', { class: 'muted' }, place ? [place.city, country(place.country)].filter(Boolean).join(', ') : ''),
        ),
      ),
      ...notices,
      gallery(x),
      (x.categories || []).length
        ? el(
            'ul',
            { class: 'chips-list', 'aria-label': T.categoriesTitle },
            x.categories.map(c => el('li', {}, T.categories[c] || c)),
          )
        : null,
      el('p', { class: 'desc', lang }, x.description || T.noDescription),
      hours ? el('h2', {}, T.hours) : null,
      hours
        ? el(
            'dl',
            { class: 'hours' },
            WEEK.flatMap((day, index) => {
              const ranges = Array.isArray(hours.week && hours.week[day]) ? hours.week[day] : [];
              return [
                el('dt', {}, dayName(index)),
                el('dd', {}, ranges.length ? ranges.map(r => `${r.from}–${r.to}`).join(', ') : T.closed),
              ];
            }),
          )
        : null,
      hours && Array.isArray(hours.closedDates) && hours.closedDates.length
        ? el(
            'p',
            { class: 'muted small' },
            `${T.closedDates} ${hours.closedDates.map(d => onClock(d, DAY)).join(', ')}`,
          )
        : null,
      best.length ? el('h2', {}, T.bestTimes) : null,
      best.length
        ? el(
            'ul',
            { class: 'facts-list best-times' },
            best.map(b =>
              el(
                'li',
                { 'data-crowd': b.crowd },
                el(
                  'strong',
                  {},
                  Array.isArray(b.months) && b.months.length ? b.months.map(monthName).join(', ') : T.wholeYear,
                ),
                ` · ${b.from}–${b.to} · `,
                crowd(b.crowd),
                T.crowd[b.crowd] || b.crowd,
              ),
            ),
          )
        : null,
      place ? el('h2', {}, T.place) : null,
      place
        ? el(
            'p',
            { class: 'place' },
            el('span', {}, place.address),
            el('br'),
            el('span', { class: 'muted' }, [place.city, country(place.country)].filter(Boolean).join(', ')),
          )
        : null,
      place ? el('div', { class: 'place-map', id: 'place-map' }) : null,
      el('section', { class: 'auth-card trust', id: 'report-box', hidden: '' }),
    );
    const side = el(
      'aside',
      { class: 'auth-card stay-card experience-side' },
      el('h2', {}, T.price),
      !price
        ? el('p', { class: 'muted' }, T.noPrice)
        : price.free
          ? el('p', { class: 'price' }, el('b', {}, T.free))
          : [
              el('p', { class: 'price' }, el('b', {}, money(price.perAdult, price.currency)), ' ', T.perAdult),
              price.perChild != null ? el('p', { class: 'muted' }, `${money(price.perChild, price.currency)} ${T.perChild}`) : null, // prettier-ignore
            ],
      price ? el('p', { class: 'muted small' }, T.indicative) : null,
      el('h2', {}, T.access),
      !access
        ? el('p', { class: 'muted' }, T.noAccess)
        : access.mode === 'external' && access.bookingUrl
          ? [
              el('p', {}, T.external),
              el(
                'p',
                {},
                el(
                  'a',
                  {
                    class: 'pill-btn primary booking-link',
                    href: access.bookingUrl,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                  },
                  T.book,
                ),
              ),
              el('p', { class: 'muted small booking-url' }, access.bookingUrl),
            ]
          : el('p', {}, T.freeAccess),
      el('h2', {}, T.dates),
      dates.length
        ? el(
            'ul',
            { class: 'facts-list dates' },
            dates.map(o =>
              el(
                'li',
                { class: 'occurrence', 'data-occurrence': o.id, 'data-status': o.status },
                el('span', { class: 'when' }, when(o)),
                o.status === 'cancelled' ? [' ', el('span', { class: 'pill cancelled' }, T.cancelled)] : null,
                o.capacity != null ? el('span', { class: 'muted' }, ` · ${fill(T.capacity, { n: o.capacity })}`) : null,
              ),
            ),
          )
        : el('p', { class: 'muted' }, hours || best.length ? T.noDates : T.noSchedule),
    );
    box.replaceChildren(el('div', { class: 'listing-grid' }, main, side));
  }

  // ---- a suspended experience, read by an administrator: the way to reinstate it, on the moderation page --------------------
  // Whether the reader is an administrator is what the navigation asks too (GET /admin/verification-requests answers them only).
  async function reinstate(x, auth) {
    const admin = await S.call('/admin/verification-requests', { auth }).catch(() => ({ status: 0 }));
    const box = document.getElementById('reinstate');
    if (admin.status !== 200 || !box) return;
    box.replaceChildren(
      el(
        'a',
        { class: 'pill-btn', href: `../admin/moderation/${S.keep}#experience/${encodeURIComponent(x.id)}` },
        T.reinstate,
      ),
    );
    box.hidden = false;
  }

  // ---- a report, from a signed-in reader who is not on its organiser side, for the reasons a listing is reported for --------
  async function report(x, auth) {
    const [me, organisations] = await Promise.all([
      S.call('/accounts/me', { auth }).catch(() => ({ status: 0 })),
      S.call('/organisations/mine', { auth }).catch(() => ({ status: 0 })),
    ]);
    if (me.status !== 200 || !me.data) return;
    const theirs =
      x.accountId === me.data.id ||
      (x.organisationId &&
        organisations.status === 200 &&
        Array.isArray(organisations.data) &&
        organisations.data.some(o => o.id === x.organisationId));
    if (theirs) return;
    const section = document.getElementById('report-box');
    const R = T.report;
    section.hidden = false;
    section.replaceChildren(
      el(
        'details',
        { class: 'report' },
        el('summary', {}, R.title),
        el(
          'form',
          { id: 'report', class: 'report-form' },
          el(
            'div',
            { class: 'field' },
            el('label', { for: 'report-reason' }, R.reason),
            el(
              'select',
              { id: 'report-reason', name: 'reason' },
              Object.entries(R.reasons).map(([k, v]) => el('option', { value: k }, v)),
            ),
          ),
          el(
            'div',
            { class: 'field' },
            el('label', { for: 'report-details' }, R.details),
            el('textarea', { id: 'report-details', name: 'details', rows: '3', maxlength: '1000' }),
          ),
          el('button', { class: 'pill-btn', type: 'submit' }, R.send),
        ),
      ),
    );
    const form = document.getElementById('report');
    form.addEventListener('submit', e => {
      e.preventDefault();
      busy(form.querySelector('button'), async () => {
        hide();
        const body = { reason: form.elements.reason.value };
        const details = form.elements.details.value.trim();
        if (details) body.details = details;
        const made = await command('/experiences/' + encodeURIComponent(x.id) + '/report', { body, auth });
        if (!made) return;
        show('ok', R.sent);
        form.closest('details').open = false;
      });
    });
  }
})();
