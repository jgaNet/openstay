// My experiences, for an organiser (site/experiences/): each experience the signed-in account organises, or an organisation it
// owns or manages does (GET /my/experiences), with its status — draft, published, unpublished, archived, and suspended by
// moderation — and a new one drafted for the account or for one of its organisations (POST /experiences). An experience's page
// (`#<id>`) is its editor, driven by its checklist (GET /experiences/{id}/checklist) as a listing's tools are: what it is
// (PUT /experiences/{id}: the language it is written in, its title, its description, one to three categories), its translations
// (PUT /experiences/{id}/translations/{lang}), its place (PUT /experiences/{id}/location: an address found on the map with the
// maps' finder, its town, its country and its time zone), how it is attended (PUT .../access), its indicative price
// (PUT .../price), its opening hours (PUT .../opening-hours), the best times to come (PUT .../best-times), its dates
// (POST .../occurrences, POST /occurrences/{id}/cancel), its photos (as a listing's: the bytes, an address, the order, a removal),
// and its life — published, unpublished, archived — each asked to confirm. The page decides nothing: every refusal is the rule's
// name, in the page's words, and an organiser's text is put back in the page as text.
(() => {
  'use strict';
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../login/' });
  const esc = S.esc;
  const list = document.getElementById('list');
  const creator = document.getElementById('create');
  const allExperiences = document.getElementById('all-experiences');
  const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const LANGUAGES = ['fr', 'en', 'de', 'es', 'it', 'nl', 'pt', 'ja'];
  const COUNTRIES = ['AT', 'BE', 'CH', 'DE', 'ES', 'FR', 'GB', 'IE', 'IT', 'JP', 'LU', 'NL', 'PT', 'US'];
  const CURRENCIES = ['EUR', 'CHF', 'GBP', 'JPY'];
  // The country's main zone, proposed for the organiser to confirm when an address is found there; they may write another.
  const MAIN_ZONE = { AT: 'Europe/Vienna', BE: 'Europe/Brussels', CH: 'Europe/Zurich', DE: 'Europe/Berlin', ES: 'Europe/Madrid', FR: 'Europe/Paris', GB: 'Europe/London', IE: 'Europe/Dublin', IT: 'Europe/Rome', JP: 'Asia/Tokyo', LU: 'Europe/Luxembourg', NL: 'Europe/Amsterdam', PT: 'Europe/Lisbon', US: 'America/New_York' }; // prettier-ignore
  const DAY = { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' };
  /** Which tools of an experience are open, so that what the organiser was doing stays open when the page reads it again. */
  const opened = new Map();

  const fill = (str, v) => str.replace(/\{(\w+)\}/g, (_, k) => (v[k] === undefined ? '' : String(v[k])));
  const digits = currency => new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits; // prettier-ignore
  const toMajor = (minor, currency) => (minor == null ? '' : String(minor / 10 ** digits(currency)));
  const toMinor = (text, currency) => {
    const v = String(text || '')
      .trim()
      .replace(',', '.');
    if (!v) return null;
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(n * 10 ** digits(currency)) : null;
  };
  const named = (type, code) => {
    try {
      return new Intl.DisplayNames([T.locale], { type }).of(code) || code;
    } catch {
      return code;
    }
  };
  const monthName = month =>
    new Intl.DateTimeFormat(T.locale, { month: 'short', timeZone: 'UTC' }).format(
      new Date(Date.UTC(2024, month - 1, 1)),
    );
  const dayName = index =>
    new Intl.DateTimeFormat(T.locale, { weekday: 'long', timeZone: 'UTC' }).format(
      new Date(Date.UTC(2024, 0, 1 + index)),
    );
  const onClock = (text, options) => {
    const date = new Date(`${text.length === 10 ? `${text}T00:00` : text}:00Z`);
    return Number.isNaN(date.getTime())
      ? text
      : new Intl.DateTimeFormat(T.locale, { ...options, timeZone: 'UTC' }).format(date);
  };
  const path = (x, rest = '') => '/experiences/' + encodeURIComponent(x.id) + rest;

  if (!S.api) return show('notice', T.prelaunch);
  const auth = S.token.get();
  const here = location.pathname + location.search + location.hash;
  const login = '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(here);
  if (!auth) return void (location.href = login);
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  zones();
  create();
  load();

  async function load() {
    list.innerHTML = `<p class="muted">${T.loading}</p>`;
    const r = await S.call('/my/experiences', { auth }).catch(() => ({ status: 0 }));
    if (r.status === 401) return (S.token.clear(), (location.href = login));
    if (r.status !== 200 || !Array.isArray(r.data)) return void (list.innerHTML = `<p class="alert error">${T.network}</p>`); // prettier-ignore
    if (!r.data.length) return void (list.innerHTML = `<div class="empty"><p>${T.none}</p></div>`);
    list.innerHTML = '';
    for (const x of r.data) {
      const card = document.createElement('section');
      card.className = 'auth-card listing-card experience-card' + (x.status === 'archived' ? ' inactive' : '');
      card.id = 'x-' + x.id;
      card.innerHTML = `<button type="button" class="listing-summary" aria-controls="more-${esc(x.id)}"><span class="summary-cover"></span><span class="summary-text"><span class="summary-title"></span><span class="summary-where muted"></span><span class="summary-pills"></span></span></button><div class="listing-more" id="more-${esc(x.id)}"></div>`;
      summary(card, x);
      card.querySelector('.listing-summary').addEventListener('click', () => {
        if (decodeURIComponent(location.hash.slice(1)) === x.id) return;
        location.hash = encodeURIComponent(x.id);
      });
      list.appendChild(card);
    }
    toNamed();
  }

  function summary(card, x) {
    const first = (x.photos || [])[0];
    card.querySelector('.summary-cover').innerHTML = first
      ? `<img src="${esc(first.url)}" alt="" loading="lazy" />`
      : '<span aria-hidden="true">🧭</span>';
    const title = card.querySelector('.summary-title');
    title.textContent = x.title || T.untitled;
    title.title = x.title || '';
    card.querySelector('.summary-where').textContent = x.location ? x.location.city : T.notPlaced;
    card.querySelector('.summary-pills').innerHTML = pills(x);
  }
  const pill = s => `<span class="pill ${esc(s)}">${esc(T.status[s] || s)}</span>`;
  const pills = x => pill(x.status) + (x.suspendedAt && x.status !== 'archived' ? ' ' + pill('suspended') : '');

  // An experience's page (`#<id>`): that one alone, open, under a link back to all of them; with none named, the list.
  function toNamed() {
    const id = decodeURIComponent(location.hash.slice(1));
    const card = id && document.getElementById('x-' + id);
    document.documentElement.classList.toggle('one-listing', !!card);
    allExperiences.hidden = !card;
    creator.hidden = !!card;
    list.querySelectorAll('.listing-card').forEach(each => {
      const it = each === card;
      each.classList.toggle('open', it);
      each.classList.toggle('named', it);
      each.querySelector('.listing-summary').setAttribute('aria-expanded', String(it));
      const more = each.querySelector('.listing-more');
      more.hidden = !it;
      if (!it) more.replaceChildren();
    });
    if (card) {
      window.scrollTo(0, 0);
      editor(card, id);
    }
  }
  allExperiences.href = location.pathname + S.keep;
  allExperiences.addEventListener('click', e => {
    e.preventDefault();
    history.pushState(null, '', location.pathname + location.search);
    toNamed();
  });
  window.addEventListener('popstate', toNamed);
  window.addEventListener('hashchange', toNamed);

  // ---- a new experience: a draft, for the account or for an organisation it owns or manages --------------------------------
  async function create() {
    const [me, o] = await Promise.all([
      S.call('/accounts/me', { auth }).catch(() => ({ status: 0 })),
      S.call('/organisations/mine', { auth }).catch(() => ({ status: 0 })),
    ]);
    const myId = me.status === 200 && me.data ? me.data.id : null;
    const managed = (o.status === 200 && Array.isArray(o.data) ? o.data : []).filter(
      org =>
        org.ownerId === myId ||
        (org.members || []).some(m => m.accountId === myId && (m.role === 'manager' || m.role === 'owner')),
    );
    const C = T.create;
    creator.innerHTML = `<h2>${C.title}</h2><p class="muted small">${C.hint}</p>
      <form class="inline" id="create-form">
        ${managed.length ? `<div class="field"><label for="create-for">${C.for}</label><select id="create-for" name="organisationId"><option value="">${C.me}</option>${managed.map(org => `<option value="${esc(org.id)}">${esc(org.name)}</option>`).join('')}</select></div>` : ''}
        <button class="pill-btn primary" type="submit">${C.button}</button>
      </form>`;
    const form = creator.querySelector('form');
    form.addEventListener('submit', e => {
      e.preventDefault();
      busy(form.querySelector('button'), async () => {
        hide();
        const organisationId = form.elements.organisationId ? form.elements.organisationId.value : '';
        const made = await command('/experiences', { body: organisationId ? { organisationId } : {}, auth });
        if (!made) return;
        await load();
        if (made.result && made.result.id) location.hash = encodeURIComponent(made.result.id);
        show('ok', C.done);
      });
    });
  }

  // ---- the editor: the experience read again with its checklist, each tool folded, the open ones kept open ------------------
  async function editor(card, id) {
    const more = card.querySelector('.listing-more');
    if (!more.childElementCount) more.innerHTML = `<p class="muted">${T.loading}</p>`;
    const mine = await S.call('/my/experiences', { auth }).catch(() => ({ status: 0 }));
    const listed = mine.status === 200 && Array.isArray(mine.data) ? mine.data.find(each => each.id === id) : null;
    if (!listed) return void (more.innerHTML = `<p class="alert error">${T.network}</p>`);
    // Its own text, in the language it is written in: the organiser edits that one.
    const [read, checklist] = await Promise.all([
      S.call(path(listed), { auth, language: listed.defaultLanguage || T.lang }).catch(() => ({ status: 0 })),
      S.call(path(listed, '/checklist'), { auth, language: T.lang }).catch(() => ({ status: 0 })),
    ]);
    if (read.status !== 200) return void (more.innerHTML = `<p class="alert error">${T.network}</p>`);
    const x = read.data;
    summary(card, x);
    const keep = opened.get(id) || new Set();
    opened.set(id, keep);
    more.innerHTML = `<p class="muted small"><a href="../experience/${S.keep}#${encodeURIComponent(x.id)}">${x.status === 'published' ? T.seePage : T.seePreview}</a></p>
      <div class="x-life"></div>
      <div class="x-tools"></div>`;
    life(x, checklist.status === 200 ? checklist.data : null, more.querySelector('.x-life'));
    if (x.status === 'archived') return;
    const tools = more.querySelector('.x-tools');
    const tool = (key, title, state, build) => {
      const details = document.createElement('details');
      details.className = 'x-tool';
      details.dataset.key = key;
      details.innerHTML = `<summary>${title} <span class="muted small">· ${state}</span></summary><div class="x-body"></div>`;
      details.open = keep.has(key);
      details.addEventListener('toggle', () => (details.open ? keep.add(key) : keep.delete(key)));
      tools.appendChild(details);
      build(details.querySelector('.x-body'));
    };
    const steps = new Map((checklist.status === 200 ? checklist.data.steps : []).map(s => [s.key, s]));
    const state = key => (steps.get(key) ? (steps.get(key).done ? T.done : T.todo) : '');
    const again = () => editor(card, id);
    tool('description', T.describe.title, state('description'), body => describe(x, body, again));
    tool('translations', T.translate.title, x.translations.length ? x.translations.map(l => named('language', l)).join(', ') : T.translate.none, body => translations(x, body, again)); // prettier-ignore
    tool('location', T.place.title, state('location'), body => place(x, body, again));
    tool('access', T.access.title, state('access'), body => access(x, body, again));
    tool('price', T.price.title, state('price'), body => price(x, body, again));
    tool('hours', T.hours.title, x.openingHours ? T.done : T.todo, body => hours(x, body, again));
    tool('best', T.best.title, x.bestTimes.length ? fill(T.best.count, { n: x.bestTimes.length }) : T.todo, body => bestTimes(x, body, again)); // prettier-ignore
    tool('dates', T.dates.title, '', body => dates(x, body));
    tool('photos', T.photos.title, `${x.photos.length} / 20`, body => photos(x, body, again));
  }

  /** A command of the editor: the refusal in the alert box, the success said, and the experience read again. */
  const send = (button, pathOf, options, done, again) =>
    busy(button, async () => {
      hide();
      const made = await command(pathOf, { auth, ...options });
      if (!made) return;
      await again();
      show('ok', done);
    });

  // ---- its life: the checklist, what publishing would still refuse, and publish, unpublish, archive, each confirmed ---------
  function life(x, checklist, box) {
    const L = T.life;
    const blockers = checklist ? checklist.publishBlockers : [];
    box.innerHTML = `<div class="x-checklist">
      ${x.suspendedAt ? `<p class="alert error">${L.suspended}</p>` : ''}
      ${x.status === 'archived' ? `<p class="alert notice">${L.archived}</p>` : ''}
      ${
        checklist
          ? `<p class="muted small">${fill(L.progress, { done: checklist.progress.done, total: checklist.progress.total })}</p>
      <ul class="x-steps">${checklist.steps.map(s => `<li data-step="${esc(s.key)}" data-done="${s.done}">${s.done ? '✓ ' : ''}${esc(T.steps[s.key] || s.key)}${s.required ? '' : ` <span class="muted">(${L.recommended})</span>`}</li>`).join('')}</ul>`
          : ''
      }
      ${x.status !== 'published' && x.status !== 'archived' ? (blockers.length ? `<p class="small"><strong>${L.blockers}</strong></p><ul class="x-blockers">${blockers.map(b => `<li data-code="${esc(b.code)}">${T.errors[b.code] || esc(b.message)}</li>`).join('')}</ul>` : `<p class="small">${L.ready}</p>`) : ''}
      <div class="actions"></div></div>`;
    const actions = box.querySelector('.actions');
    const button = (label, cls, ask, to, done) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pill-btn ' + cls;
      b.textContent = label;
      b.addEventListener('click', () => {
        if (!confirm(ask)) return;
        send(b, path(x, to), { body: {} }, done, async () => {
          await load();
        });
      });
      actions.appendChild(b);
    };
    if (x.status === 'draft' || x.status === 'unpublished')
      button(L.publish, 'primary', L.confirmPublish, '/publish', L.published);
    if (x.status === 'published') button(L.unpublish, '', L.confirmUnpublish, '/unpublish', L.unpublished);
    if (x.status !== 'archived') button(L.archive, 'danger', L.confirmArchive, '/archive', L.archivedDone);
  }

  // ---- what it is: its language, its title, its description, one to three categories ------------------------------------
  function describe(x, body, again) {
    const D = T.describe;
    const lang = x.defaultLanguage || T.lang;
    const chosen = new Set(x.categories || []);
    body.innerHTML = `<form class="report-form" novalidate>
      <div class="field"><label for="dl-${esc(x.id)}">${D.language}</label><select id="dl-${esc(x.id)}" name="defaultLanguage">${LANGUAGES.map(l => `<option value="${l}" ${l === lang ? 'selected' : ''}>${esc(named('language', l))}</option>`).join('')}</select></div>
      <div class="field"><label for="dt-${esc(x.id)}">${D.titleField}</label><input id="dt-${esc(x.id)}" name="title" type="text" value="${esc(x.title || '')}" /></div>
      <div class="field"><label for="dd-${esc(x.id)}">${D.description}</label><textarea id="dd-${esc(x.id)}" name="description" rows="6">${esc(x.description || '')}</textarea></div>
      <fieldset class="setting-family"><legend>${D.categories}</legend><div class="chips-pick">${Object.entries(
        T.categories,
      )
        .map(
          ([k, v]) =>
            `<label class="chip-pick"><input type="checkbox" name="categories" value="${k}" ${chosen.has(k) ? 'checked' : ''} /><span>${esc(v)}</span></label>`,
        )
        .join('')}</div></fieldset>
      <p class="muted small">${D.hint}</p>
      <button class="pill-btn primary" type="submit">${T.save}</button></form>`;
    const form = body.querySelector('form');
    form.addEventListener('submit', e => {
      e.preventDefault();
      send(
        form.querySelector('button'),
        path(x),
        {
          method: 'PUT',
          body: {
            defaultLanguage: form.elements.defaultLanguage.value,
            title: form.elements.title.value,
            description: form.elements.description.value,
            categories: [...form.querySelectorAll('input[name="categories"]:checked')].map(i => i.value),
          },
        },
        D.saved,
        again,
      );
    });
  }

  // ---- its translations: a title and a description in another language, each read back to be changed ---------------------
  function translations(x, body, again) {
    const R = T.translate;
    const others = LANGUAGES.filter(l => l !== x.defaultLanguage);
    body.innerHTML = `${x.defaultLanguage ? '' : `<p class="alert notice">${R.describeFirst}</p>`}
      <p class="muted small">${R.hint}</p>
      <form class="report-form" novalidate>
      <div class="field"><label for="tl-${esc(x.id)}">${R.language}</label><select id="tl-${esc(x.id)}" name="lang">${others.map(l => `<option value="${l}">${esc(named('language', l))}${x.translations.includes(l) ? ' ✓' : ''}</option>`).join('')}</select></div>
      <div class="field"><label for="tt-${esc(x.id)}">${T.describe.titleField}</label><input id="tt-${esc(x.id)}" name="title" type="text" /></div>
      <div class="field"><label for="td-${esc(x.id)}">${T.describe.description}</label><textarea id="td-${esc(x.id)}" name="description" rows="6"></textarea></div>
      <button class="pill-btn primary" type="submit">${T.save}</button></form>`;
    const form = body.querySelector('form');
    const fetchOne = async () => {
      const lang = form.elements.lang.value;
      form.elements.title.value = '';
      form.elements.description.value = '';
      if (!x.translations.includes(lang)) return;
      const r = await S.call(path(x), { auth, language: lang }).catch(() => ({ status: 0 }));
      if (r.status === 200 && r.data.language === lang && form.elements.lang.value === lang) {
        form.elements.title.value = r.data.title || '';
        form.elements.description.value = r.data.description || '';
      }
    };
    form.elements.lang.addEventListener('change', fetchOne);
    fetchOne();
    form.addEventListener('submit', e => {
      e.preventDefault();
      const lang = form.elements.lang.value;
      send(
        form.querySelector('button'),
        path(x, '/translations/' + encodeURIComponent(lang)),
        { method: 'PUT', body: { title: form.elements.title.value, description: form.elements.description.value } },
        fill(R.saved, { language: named('language', lang) }),
        again,
      );
    });
  }

  // ---- its place: an address found with the maps' finder, the point adjusted on the map, its town, country and time zone ----
  function place(x, body, again) {
    const P = T.place;
    const at = x.location;
    let point = at ? { latitude: at.latitude, longitude: at.longitude } : null;
    body.innerHTML = `<form class="report-form" novalidate>
      <div class="inline"><div class="field"><label for="pq-${esc(x.id)}">${P.find}</label><input id="pq-${esc(x.id)}" name="query" type="text" autocomplete="street-address" /></div><button class="pill-btn" type="button" data-find>${P.findButton}</button></div>
      <p class="muted small x-point" role="status"></p>
      <details class="x-map"><summary class="small">${P.adjust}</summary><div class="picker"></div></details>
      <div class="field"><label for="pa-${esc(x.id)}">${P.address}</label><input id="pa-${esc(x.id)}" name="address" type="text" value="${esc(at ? at.address : '')}" /></div>
      <div class="two"><div class="field"><label for="pc-${esc(x.id)}">${P.city}</label><input id="pc-${esc(x.id)}" name="city" type="text" value="${esc(at ? at.city : '')}" /></div>
      <div class="field"><label for="po-${esc(x.id)}">${P.country}</label><select id="po-${esc(x.id)}" name="country"><option value=""></option>${COUNTRIES.map(c => `<option value="${c}" ${at && at.country === c ? 'selected' : ''}>${esc(named('region', c))}</option>`).join('')}</select></div></div>
      <div class="field"><label for="pz-${esc(x.id)}">${P.zone}</label><input id="pz-${esc(x.id)}" name="timeZone" type="text" list="tz-list" value="${esc(at ? at.timeZone : '')}" /><span class="hint">${P.zoneHint}</span></div>
      <button class="pill-btn primary" type="submit">${T.save}</button></form>`;
    const form = body.querySelector('form');
    const F = form.elements;
    const where = body.querySelector('.x-point');
    const say = () => (where.textContent = point ? P.placed : P.notPlaced);
    say();
    let suggested = '';
    const found = f => {
      if (!f) return;
      if (f.address) F.address.value = f.address;
      if (f.city) F.city.value = f.city;
      if (COUNTRIES.includes(f.country)) {
        F.country.value = f.country;
        // The country's main zone, proposed while the organiser has not written another.
        if (!F.timeZone.value || F.timeZone.value === suggested) F.timeZone.value = suggested = MAIN_ZONE[f.country];
      }
    };
    const findIt = async () => {
      const f = window.AkosteMap ? await window.AkosteMap.locate(F.query.value) : null;
      if (!f) return void (where.textContent = P.notFound);
      point = { latitude: Number(f.latitude.toFixed(6)), longitude: Number(f.longitude.toFixed(6)) };
      found(f);
      where.textContent = fill(P.foundAt, { place: f.label });
      mapOpen = false;
      if (map.open) drawMap();
    };
    body.querySelector('[data-find]').addEventListener('click', findIt);
    F.query.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        findIt();
      }
    });
    const map = body.querySelector('.x-map');
    let mapOpen = false;
    const drawMap = () => {
      mapOpen = true;
      window.AkosteMap.picker(body.querySelector('.picker'), { ...(point || {}), query: F.address.value }, (p, f) => {
        point = p;
        found(f);
        where.textContent = P.moved;
      });
    };
    map.addEventListener('toggle', () => {
      if (map.open && !mapOpen && window.AkosteMap) drawMap();
    });
    form.addEventListener('submit', e => {
      e.preventDefault();
      hide();
      if (!point) return show('error', P.needPoint);
      send(
        form.querySelector('button[type="submit"]'),
        path(x, '/location'),
        {
          method: 'PUT',
          body: {
            ...point,
            address: F.address.value,
            city: F.city.value,
            country: F.country.value,
            timeZone: F.timeZone.value.trim(),
          },
        },
        P.saved,
        again,
      );
    });
  }

  // ---- how it is attended: free access, or booked at the organiser's, at an https address -----------------------------------
  function access(x, body, again) {
    const A = T.access;
    const mode = x.access ? x.access.mode : '';
    body.innerHTML = `<form class="report-form" novalidate>
      <fieldset><legend class="sr-only">${A.title}</legend>
      <label class="check"><input type="radio" name="mode" value="free" ${mode === 'free' ? 'checked' : ''} /> ${A.free}</label>
      <label class="check"><input type="radio" name="mode" value="external" ${mode === 'external' ? 'checked' : ''} /> ${A.external}</label></fieldset>
      <div class="field x-url"><label for="au-${esc(x.id)}">${A.url}</label><input id="au-${esc(x.id)}" name="bookingUrl" type="url" placeholder="https://…" value="${esc((x.access && x.access.bookingUrl) || '')}" /></div>
      <p class="muted small">${A.hint}</p>
      <button class="pill-btn primary" type="submit">${T.save}</button></form>`;
    const form = body.querySelector('form');
    const url = body.querySelector('.x-url');
    const toggle = () => (url.hidden = form.elements.mode.value !== 'external');
    toggle();
    form.querySelectorAll('input[name="mode"]').forEach(r => r.addEventListener('change', toggle));
    form.addEventListener('submit', e => {
      e.preventDefault();
      const m = form.elements.mode.value;
      send(
        form.querySelector('button'),
        path(x, '/access'),
        {
          method: 'PUT',
          body: { mode: m, bookingUrl: m === 'external' ? form.elements.bookingUrl.value.trim() : null },
        },
        A.saved,
        again,
      );
    });
  }

  // ---- its indicative price: free, or per adult and optionally per child, in a currency; paid at the organiser's ----------
  function price(x, body, again) {
    const P = T.price;
    const p = x.price;
    const currency = (p && p.currency) || 'EUR';
    body.innerHTML = `<form class="report-form" novalidate>
      <fieldset><legend class="sr-only">${P.title}</legend>
      <label class="check"><input type="radio" name="free" value="true" ${p && p.free ? 'checked' : ''} /> ${P.free}</label>
      <label class="check"><input type="radio" name="free" value="false" ${p && !p.free ? 'checked' : ''} /> ${P.paid}</label></fieldset>
      <div class="x-amounts"><div class="two"><div class="field"><label for="pp-${esc(x.id)}">${P.perAdult}</label><input id="pp-${esc(x.id)}" name="perAdult" type="text" inputmode="decimal" value="${esc(p && !p.free ? toMajor(p.perAdult, currency) : '')}" /></div>
      <div class="field"><label for="pk-${esc(x.id)}">${P.perChild}</label><input id="pk-${esc(x.id)}" name="perChild" type="text" inputmode="decimal" value="${esc(p && !p.free && p.perChild != null ? toMajor(p.perChild, currency) : '')}" /></div></div>
      <div class="field"><label for="py-${esc(x.id)}">${P.currency}</label><select id="py-${esc(x.id)}" name="currency">${CURRENCIES.map(c => `<option value="${c}" ${c === currency ? 'selected' : ''}>${c}</option>`).join('')}</select></div></div>
      <p class="muted small">${P.hint}</p>
      <button class="pill-btn primary" type="submit">${T.save}</button></form>`;
    const form = body.querySelector('form');
    const amounts = body.querySelector('.x-amounts');
    const toggle = () => (amounts.hidden = form.elements.free.value !== 'false');
    toggle();
    form.querySelectorAll('input[name="free"]').forEach(r => r.addEventListener('change', toggle));
    form.addEventListener('submit', e => {
      e.preventDefault();
      const free = form.elements.free.value === 'true';
      const c = form.elements.currency.value;
      send(
        form.querySelector('button'),
        path(x, '/price'),
        {
          method: 'PUT',
          body: free
            ? { free: true }
            : {
                free: false,
                perAdult: toMinor(form.elements.perAdult.value, c),
                perChild: toMinor(form.elements.perChild.value, c),
                currency: c,
              },
        },
        P.saved,
        again,
      );
    });
  }

  /** A range of hours, HH:MM to HH:MM, as two fields a row can remove. */
  const range = (from = '', to = '', drop = true) =>
    `<span class="x-range"><input type="text" name="from" inputmode="numeric" placeholder="09:00" aria-label="${T.from}" value="${esc(from)}" />–<input type="text" name="to" inputmode="numeric" placeholder="18:00" aria-label="${T.to}" value="${esc(to)}" />${drop ? `<button type="button" class="linkbtn" data-drop aria-label="${T.remove}">✕</button>` : ''}</span>`;
  const wireDrops = root =>
    root
      .querySelectorAll('[data-drop]')
      .forEach(b => (b.onclick = () => b.closest('.x-range, .x-row, .x-date').remove()));

  // ---- its opening hours: ranges of hours for each day of the week, in the place's time, and the dates it is closed ---------
  function hours(x, body, again) {
    const H = T.hours;
    const h = x.openingHours;
    body.innerHTML = `<form class="report-form" novalidate>
      <p class="muted small">${H.hint}</p>
      <div class="x-week">${WEEK.map(
        (d, i) =>
          `<div class="x-day" data-day="${d}"><span class="x-day-name">${esc(dayName(i))}</span><span class="x-ranges">${((h && h.week[d]) || []).map(r => range(r.from, r.to)).join('')}</span><button type="button" class="linkbtn small" data-add-range>${H.addRange}</button></div>`,
      ).join('')}</div>
      <p class="small"><strong>${H.closedDates}</strong></p>
      <div class="x-dates">${((h && h.closedDates) || []).map(d => `<span class="x-date"><input type="date" name="closed" aria-label="${H.closedDate}" value="${esc(d)}" /><button type="button" class="linkbtn" data-drop aria-label="${T.remove}">✕</button></span>`).join('')}</div>
      <button type="button" class="linkbtn small" data-add-date>${H.addDate}</button>
      <div class="actions"><button class="pill-btn primary" type="submit">${T.save}</button>${h ? `<button class="pill-btn" type="button" data-clear>${H.clear}</button>` : ''}</div></form>`;
    const form = body.querySelector('form');
    wireDrops(form);
    form.querySelectorAll('[data-add-range]').forEach(b =>
      b.addEventListener('click', () => {
        b.previousElementSibling.insertAdjacentHTML('beforeend', range());
        wireDrops(form);
        b.previousElementSibling.lastElementChild.querySelector('input').focus();
      }),
    );
    form.querySelector('[data-add-date]').addEventListener('click', () => {
      form
        .querySelector('.x-dates')
        .insertAdjacentHTML(
          'beforeend',
          `<span class="x-date"><input type="date" name="closed" aria-label="${H.closedDate}" /><button type="button" class="linkbtn" data-drop aria-label="${T.remove}">✕</button></span>`,
        );
      wireDrops(form);
    });
    const save = (button, body) => send(button, path(x, '/opening-hours'), { method: 'PUT', body }, H.saved, again);
    form.addEventListener('submit', e => {
      e.preventDefault();
      const week = {};
      form.querySelectorAll('.x-day').forEach(day => {
        const ranges = [...day.querySelectorAll('.x-range')]
          .map(r => ({
            from: r.querySelector('[name="from"]').value.trim(),
            to: r.querySelector('[name="to"]').value.trim(),
          }))
          .filter(r => r.from || r.to);
        if (ranges.length) week[day.dataset.day] = ranges;
      });
      const closedDates = [...form.querySelectorAll('input[name="closed"]')].map(i => i.value).filter(Boolean);
      save(form.querySelector('button[type="submit"]'), { week, closedDates });
    });
    const clear = form.querySelector('[data-clear]');
    if (clear) clear.addEventListener('click', () => save(clear, { week: {}, closedDates: [] }));
  }

  // ---- the best times to come: for months or the whole year, a range of hours, and how busy it is then --------------------
  function bestTimes(x, body, again) {
    const B = T.best;
    const row = (b = { months: null, from: '', to: '', crowd: 'quiet' }) => {
      const months = new Set(b.months || []);
      return `<fieldset class="x-row"><legend class="sr-only">${B.title}</legend>
        <div class="chips-pick x-months">${Array.from({ length: 12 }, (_, i) => i + 1)
          .map(
            m =>
              `<label class="chip-pick"><input type="checkbox" name="month" value="${m}" ${months.has(m) ? 'checked' : ''} /><span>${esc(monthName(m))}</span></label>`,
          )
          .join('')}</div>
        <div class="inline">${range(b.from, b.to, false)}<div class="field"><label>${B.crowd}<select name="crowd">${['quiet', 'moderate', 'busy'].map(c => `<option value="${c}" ${b.crowd === c ? 'selected' : ''}>${esc(T.crowd[c])}</option>`).join('')}</select></label></div>
        <button type="button" class="linkbtn small" data-drop>${B.remove}</button></div></fieldset>`;
    };
    body.innerHTML = `<form class="report-form" novalidate>
      <p class="muted small">${B.hint}</p>
      <div class="x-rows">${x.bestTimes.map(row).join('')}</div>
      <button type="button" class="linkbtn small" data-add>${B.add}</button>
      <div class="actions"><button class="pill-btn primary" type="submit">${T.save}</button></div></form>`;
    const form = body.querySelector('form');
    wireDrops(form);
    form.querySelector('[data-add]').addEventListener('click', () => {
      form.querySelector('.x-rows').insertAdjacentHTML('beforeend', row());
      wireDrops(form);
    });
    form.addEventListener('submit', e => {
      e.preventDefault();
      const times = [...form.querySelectorAll('.x-row')].map(r => {
        const months = [...r.querySelectorAll('input[name="month"]:checked')].map(i => Number(i.value));
        return {
          months: months.length ? months : null,
          from: r.querySelector('[name="from"]').value.trim(),
          to: r.querySelector('[name="to"]').value.trim(),
          crowd: r.querySelector('[name="crowd"]').value,
        };
      });
      send(form.querySelector('button[type="submit"]'), path(x, '/best-times'), { method: 'PUT', body: { times } }, B.saved, again); // prettier-ignore
    });
  }

  // ---- its dates: one, or one every week until a day, on the place's clock; each scheduled one may be cancelled ------------
  function dates(x, body) {
    const D = T.dates;
    const when = o => {
      const [startDay, startTime] = String(o.start).split('T');
      const [endDay, endTime] = String(o.end).split('T');
      return startDay === endDay
        ? `${onClock(startDay, DAY)}, ${startTime}–${endTime}`
        : `${onClock(startDay, DAY)}, ${startTime} – ${onClock(endDay, DAY)}, ${endTime}`;
    };
    const render = all => {
      body.innerHTML = `${all.length ? `<ul class="facts-list x-occurrences">${all.map(o => `<li class="occurrence" data-occurrence="${esc(o.id)}" data-status="${esc(o.status)}"><span class="when">${esc(when(o))}</span>${o.capacity != null ? ` <span class="muted">· ${esc(fill(D.capacity, { n: o.capacity }))}</span>` : ''} ${o.status === 'cancelled' ? `<span class="pill cancelled">${D.cancelled}</span>` : `<button type="button" class="linkbtn small" data-cancel="${esc(o.id)}">${D.cancel}</button>`}</li>`).join('')}</ul>` : `<p class="muted small">${D.none}</p>`}
        <form class="report-form" novalidate>
        <p class="small"><strong>${D.add}</strong> <span class="muted">${fill(D.zone, { zone: esc(x.location ? x.location.timeZone : '—') })}</span></p>
        <div class="two"><div class="field"><label for="os-${esc(x.id)}">${D.start}</label><input id="os-${esc(x.id)}" name="start" type="datetime-local" /></div>
        <div class="field"><label for="oe-${esc(x.id)}">${D.end}</label><input id="oe-${esc(x.id)}" name="end" type="datetime-local" /></div></div>
        <div class="two"><div class="field"><label for="oc-${esc(x.id)}">${D.capacityField}</label><input id="oc-${esc(x.id)}" name="capacity" type="number" min="1" /></div>
        <div class="field"><label for="ow-${esc(x.id)}">${D.weekly}</label><input id="ow-${esc(x.id)}" name="until" type="date" /></div></div>
        <p class="muted small">${D.hint}</p>
        <button class="pill-btn primary" type="submit">${D.schedule}</button></form>`;
      const form = body.querySelector('form');
      form.addEventListener('submit', e => {
        e.preventDefault();
        const capacity = form.elements.capacity.value.trim();
        send(
          form.querySelector('button'),
          path(x, '/occurrences'),
          {
            body: {
              start: form.elements.start.value,
              end: form.elements.end.value,
              capacity: capacity ? Number(capacity) : null,
              repeatWeeklyUntil: form.elements.until.value || null,
            },
          },
          D.scheduled,
          read,
        );
      });
      body.querySelectorAll('[data-cancel]').forEach(b =>
        b.addEventListener('click', () => {
          if (!confirm(D.confirmCancel)) return;
          send(b, '/occurrences/' + encodeURIComponent(b.dataset.cancel) + '/cancel', { body: {} }, D.cancelledDone, read); // prettier-ignore
        }),
      );
    };
    const read = async () => {
      const r = await S.call(path(x, '/occurrences'), { auth }).catch(() => ({ status: 0 }));
      if (r.status === 200 && Array.isArray(r.data)) render(r.data);
      else body.innerHTML = `<p class="alert error">${T.network}</p>`;
    };
    body.innerHTML = `<p class="muted">${T.loading}</p>`;
    read();
  }

  // ---- its photos, as a listing's: from the device or an address, the first the cover, moved and removed ------------------
  function photos(x, body, again) {
    const P = T.photos;
    const items = x.photos || [];
    body.innerHTML = `${items.length ? `<ul class="photo-grid">${items.map((ph, i) => `<li class="${i === 0 ? 'cover' : ''}"><img src="${esc(ph.url)}" alt="" loading="lazy" />${i === 0 ? `<span class="badge">${P.cover}</span>` : ''}<div class="photo-actions">${i > 0 ? `<button type="button" data-move="${esc(ph.id)}" data-dir="-1" aria-label="${P.left}">←</button>` : ''}${i < items.length - 1 ? `<button type="button" data-move="${esc(ph.id)}" data-dir="1" aria-label="${P.right}">→</button>` : ''}<button type="button" data-remove="${esc(ph.id)}" aria-label="${P.remove}">✕</button></div></li>`).join('')}</ul>` : `<p class="muted small">${P.none}</p>`}
      <p class="muted small">${P.hint}</p>
      <div class="photo-add">
        <form class="inline" data-add="url"><div class="field"><label for="pu-${esc(x.id)}">${P.fromUrl}</label><input id="pu-${esc(x.id)}" name="url" type="url" placeholder="https://…" required /></div><button class="pill-btn" type="submit">${P.add}</button></form>
        <form class="inline" data-add="file"><div class="field"><label for="pf-${esc(x.id)}">${P.fromFile}</label><input id="pf-${esc(x.id)}" name="file" type="file" accept="image/jpeg,image/png,image/webp" multiple required /></div><button class="pill-btn" type="submit">${P.add}</button></form>
      </div>
      <p class="muted small">${P.rule}</p>`;
    body.querySelectorAll('form[data-add]').forEach(f =>
      f.addEventListener('submit', e => {
        e.preventDefault();
        if (f.dataset.add === 'url')
          return send(f.querySelector('button'), path(x, '/photos/from-url'), { body: { url: f.elements.url.value.trim() } }, P.added, again); // prettier-ignore
        const files = [...f.elements.file.files];
        if (!files.length) return;
        const room = 20 - items.length;
        if (files.length > room) return show('error', fill(P.room, { n: Math.max(room, 0) }));
        busy(f.querySelector('button'), () => addFiles(files));
      }),
    );
    // Several files, one after the other, in the order chosen: each its own command, each refusal kept with the file's name.
    async function addFiles(files) {
      hide();
      const refused = [];
      let added = 0;
      for (const [i, file] of files.entries()) {
        if (files.length > 1) show('notice', fill(P.sending, { i: i + 1, n: files.length }));
        if (file.size > 10485760) {
          refused.push([file.name, T.errors.InvalidPhotoSize]);
          continue;
        }
        const made = await command(path(x, '/photos?name=' + encodeURIComponent(file.name)), {
          raw: await file.arrayBuffer(),
          auth,
          quiet: true,
        });
        if (!made) return;
        if (made.status === 'SUCCESS') added++;
        else refused.push([file.name, made.message]);
      }
      if (added) await again();
      if (!refused.length) show('ok', added === 1 ? P.added : fill(P.addedMany, { n: added }));
      else
        show(
          'error',
          `${fill(P.addedSome, { n: added })}<ul>${refused.map(([name, why]) => `<li><strong>${esc(name)}</strong> — ${why}</li>`).join('')}</ul>`,
        );
    }
    body.querySelectorAll('button[data-move]').forEach(b =>
      b.addEventListener('click', () => {
        const ids = items.map(ph => ph.id);
        const i = ids.indexOf(b.dataset.move);
        const j = i + Number(b.dataset.dir);
        [ids[i], ids[j]] = [ids[j], ids[i]];
        send(b, path(x, '/photos/order'), { method: 'PUT', body: { photoIds: ids } }, P.moved, again);
      }),
    );
    body
      .querySelectorAll('button[data-remove]')
      .forEach(b =>
        b.addEventListener('click', () =>
          send(
            b,
            path(x, '/photos/' + encodeURIComponent(b.dataset.remove) + '/remove'),
            { body: {} },
            P.removed,
            again,
          ),
        ),
      );
  }

  /** The time zones the browser knows, offered while typing one. */
  function zones() {
    if (document.getElementById('tz-list')) return;
    const all = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
    const datalist = document.createElement('datalist');
    datalist.id = 'tz-list';
    datalist.innerHTML = all.map(z => `<option value="${esc(z)}"></option>`).join('');
    document.body.appendChild(datalist);
  }
})();
