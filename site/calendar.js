// My calendar (ADR 193): the person's own agenda, without any trip — their entries beside, read-only, the stages and visits of
// the trips they belong to (GET /agenda), by list, week or month; what is booked told apart from what is only planned, what
// overlaps flagged. Things to do found around a place on a day (GET /activities), added to the calendar (POST /agenda/entries)
// or attached to a trip covering their day (POST /agenda/entries/{id}/attach); an entry removed, marked booked, a trip's visit
// detached back. One calendar link for a calendar application gathers it all (GET /agenda/calendar-link). The page decides
// nothing: every limit and refusal is the API's, shown in the page's words; it says a change is made only once the API answered.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../login/' });
  const body = document.getElementById('agenda-body');
  const heading = document.getElementById('agenda-heading');
  const modes = document.getElementById('agenda-modes');
  const linkBox = document.getElementById('calendar-link');
  const addForm = document.getElementById('add-entry');
  const findForm = document.getElementById('find-activities');
  const found = document.getElementById('found');
  const esc = S.esc;
  const link = url => (/^https?:\/\//i.test(url || '') ? url : null);
  const addDays = (iso, n) => {
    const d = new Date(iso + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  // The person's own today, as their device says it: never the server's day, never a day in UTC.
  const today = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  };
  const weekday = iso => (new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const monday = iso => addDays(iso, -weekday(iso));
  const firstOfMonth = iso => `${iso.slice(0, 7)}-01`;
  const lastOfMonth = iso => {
    const d = new Date(firstOfMonth(iso) + 'T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + 1);
    d.setUTCDate(0);
    return d.toISOString().slice(0, 10);
  };
  const fmt = (iso, options) => new Date(iso + 'T00:00:00').toLocaleDateString(T.locale, options);
  const long = iso => fmt(iso, { weekday: 'long', day: 'numeric', month: 'long' });
  const end = item => {
    if (!item.time || !item.duration) return '';
    const m = Number(item.time.slice(0, 2)) * 60 + Number(item.time.slice(3, 5)) + item.duration;
    return `–${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  };
  const KINDS = ['meal', 'walk', 'culture', 'nature', 'activity', 'shopping', 'transport', 'other'];
  const kindOf = item => (item.origin === 'stage' ? 'stage' : KINDS.includes(item.kind) ? item.kind : 'other');

  // What a failed read says: a route the API does not answer yet (404, a server not yet up to date with the site) is not the
  // person's connection; anything else that fails is.
  const failure = status => (status === 404 ? T.unavailable : T.network);

  if (!S.api) {
    show('notice', T.prelaunch);
    return;
  }
  const auth = S.token.get();
  if (!auth) {
    location.href = '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(location.pathname);
    return;
  }

  const state = { mode: 'list', anchor: today(), data: null, confirm: null };

  function range() {
    const { mode, anchor } = state;
    if (mode === 'week') return { from: monday(anchor), to: addDays(monday(anchor), 6) };
    if (mode === 'month') return { from: monday(firstOfMonth(anchor)), to: addDays(monday(lastOfMonth(anchor)), 6) };
    return { from: anchor, to: null };
  }

  async function load() {
    const { from, to } = range();
    const query = `?from=${from}${to ? `&to=${to}` : ''}`;
    const { status, data } = await S.call('/agenda' + query, { auth }).catch(() => ({ status: 0 }));
    if (status === 401) return void (location.href = '../login/' + S.keep);
    if (status !== 200 || !data || !Array.isArray(data.items))
      return void (body.innerHTML = `<p class="alert error">${esc(failure(status))}</p>`);
    state.data = data;
    draw();
  }

  const on = d => state.data.items.filter(i => (i.endDay ? i.day <= d && d < i.endDay : i.day === d));
  const tripsOn = d => state.data.trips.filter(trip => trip.from <= d && d <= trip.to);

  // A long text (a note, a summary) shows its first three lines, and a button that opens the rest and closes it again.
  const LONG = 140;
  function longText(tag, cls, text) {
    if (text.length <= LONG) return `<${tag}${cls ? ` class="${cls}"` : ''}>${esc(text)}</${tag}>`;
    return `<${tag} class="${cls ? cls + ' ' : ''}clamp">${esc(text)}</${tag}><button type="button" class="link-btn more" data-more aria-expanded="false">${esc(T.more)}</button>`;
  }
  document.addEventListener('click', e => {
    const button = e.target instanceof Element && e.target.closest('[data-more]');
    if (!button) return;
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.previousElementSibling.classList.toggle('clamp', !open);
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? T.less : T.more;
  });

  function itemHtml(item) {
    const kind = kindOf(item);
    const overlap = item.overlaps && item.overlaps.length;
    const when =
      item.origin === 'stage'
        ? T.stay
            .replace('{from}', fmt(item.day, { day: 'numeric', month: 'short' }))
            .replace('{to}', fmt(item.endDay, { day: 'numeric', month: 'short' }))
        : item.time
          ? item.time + end(item)
          : T.allDay;
    const tags = [
      `<span class="tag">${esc(T.kinds[kind])}</span>`,
      `<span class="tag ${item.booked ? 'booked' : ''}" data-booked="${item.booked ? 'yes' : 'no'}">${esc(item.booked ? T.booked : item.reservation === 'needed' ? T.toBook : T.planned)}</span>`,
      overlap ? `<span class="tag overlap" data-overlap>${esc(T.overlaps)}</span>` : '',
      item.tripName
        ? `<a class="tag trip" href="../trips/#${esc(item.tripId)}">${esc(T.trip.replace('{name}', item.tripName))}</a>`
        : `<span class="tag">${esc(T.mine)}</span>`,
    ].join('');
    const url = link(item.url);
    const confirming = state.confirm === item.id;
    const acts =
      item.origin === 'entry'
        ? [
            `<button type="button" class="pill-btn" data-action="remove" data-id="${esc(item.id)}">${esc(confirming ? T.confirmRemove : T.remove)}</button>`,
            item.booked
              ? ''
              : `<button type="button" class="pill-btn" data-action="booked" data-id="${esc(item.id)}">${esc(T.markBooked)}</button>`,
            ...tripsOn(item.day).map(
              trip =>
                `<button type="button" class="pill-btn" data-action="attach" data-id="${esc(item.id)}" data-trip="${esc(trip.id)}">${esc(T.attach.replace('{name}', trip.name))}</button>`,
            ),
          ].join('')
        : item.origin === 'visit'
          ? `<button type="button" class="pill-btn" data-action="detach" data-id="${esc(item.id)}" data-trip="${esc(item.tripId)}">${esc(T.detach)}</button>`
          : '';
    return `<li class="agenda-item k-${kind}${item.booked ? '' : ' planned'}${overlap ? ' overlap' : ''}" data-item="${esc(item.id)}" data-origin="${esc(item.origin)}">
      <p class="agenda-line"><span class="agenda-time">${esc(when)}</span> <strong>${esc(item.title)}</strong></p>
      <p class="agenda-tags">${tags}</p>
      ${item.place && item.place.name && item.origin !== 'stage' ? `<p class="muted">${esc(item.place.name)}</p>` : ''}
      ${item.note ? longText('p', 'muted', item.note) : ''}
      ${url || acts ? `<p class="agenda-acts">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(T.openLink)}</a>` : ''}${acts}</p>` : ''}
    </li>`;
  }

  const dayHtml = (d, items) =>
    `<section class="agenda-day${d === today() ? ' today' : ''}" data-day="${d}">
      <h2>${esc(long(d))}${d === today() ? ` <span class="pill">${esc(T.today)}</span>` : ''}</h2>
      ${items.length ? `<ul class="agenda-items">${items.map(itemHtml).join('')}</ul>` : `<p class="muted">${esc(T.emptyDay)}</p>`}
    </section>`;

  function draw() {
    const { mode, anchor, data } = state;
    for (const button of modes.querySelectorAll('[data-mode]'))
      button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    heading.textContent =
      mode === 'month'
        ? fmt(anchor, { month: 'long', year: 'numeric' })
        : mode === 'week'
          ? `${fmt(monday(anchor), { day: 'numeric', month: 'short' })} – ${fmt(addDays(monday(anchor), 6), { day: 'numeric', month: 'short', year: 'numeric' })}`
          : T.from.replace('{day}', long(anchor));
    if (mode === 'list') {
      const days = [...new Set(data.items.map(i => (i.day < anchor && i.endDay ? anchor : i.day)))].sort();
      body.innerHTML = days.length
        ? days
            .map(d =>
              dayHtml(
                d,
                data.items.filter(i => (i.day < anchor && i.endDay ? anchor : i.day) === d),
              ),
            )
            .join('')
        : `<p class="muted" data-empty>${esc(T.empty)}</p>`;
      return;
    }
    if (mode === 'week') {
      body.innerHTML = Array.from({ length: 7 }, (_, n) => addDays(monday(anchor), n))
        .map(d => dayHtml(d, on(d)))
        .join('');
      return;
    }
    const { from, to } = range();
    const cells = [];
    for (let d = from; d <= to; d = addDays(d, 1)) cells.push(d);
    body.innerHTML = `<div class="agenda-month">${cells
      .slice(0, 7)
      .map(d => `<span class="head">${esc(fmt(d, { weekday: 'short' }))}</span>`)
      .join('')}${cells
      .map(d => {
        const items = on(d);
        return `<button type="button" class="cell${d.slice(0, 7) === anchor.slice(0, 7) ? '' : ' other'}${d === today() ? ' today' : ''}" data-cell="${d}">
          <span class="n">${Number(d.slice(8))}</span><span class="sr-only">${esc(long(d))}</span>
          ${items
            .slice(0, 3)
            .map(i => `<span class="dot k-${kindOf(i)}${i.booked ? '' : ' planned'}">${esc(i.title)}</span>`)
            .join('')}
          ${items.length > 3 ? `<span class="more">+${items.length - 3}</span>` : ''}
        </button>`;
      })
      .join('')}</div>`;
  }

  modes.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button) return;
    if (button.dataset.mode) state.mode = button.dataset.mode;
    if (button.dataset.nav === 'today') state.anchor = today();
    if (button.dataset.nav === 'previous' || button.dataset.nav === 'next') {
      const step = button.dataset.nav === 'next' ? 1 : -1;
      if (state.mode === 'month') {
        const d = new Date(firstOfMonth(state.anchor) + 'T00:00:00Z');
        d.setUTCMonth(d.getUTCMonth() + step);
        state.anchor = d.toISOString().slice(0, 10);
      } else state.anchor = addDays(state.anchor, 7 * step);
    }
    load();
  });

  body.addEventListener('click', e => {
    const cell = e.target.closest('[data-cell]');
    if (cell) {
      state.mode = 'week';
      state.anchor = cell.dataset.cell;
      return void load();
    }
    const button = e.target.closest('button[data-action]');
    if (!button) return;
    hide();
    const id = button.dataset.id;
    const item = state.data.items.find(i => i.id === id);
    const done = text => load().then(() => show('ok', esc(text)));
    const { action } = button.dataset;
    if (action === 'remove' && state.confirm !== id) {
      state.confirm = id;
      return void draw();
    }
    busy(button, async () => {
      state.confirm = null;
      const entry = `/agenda/entries/${encodeURIComponent(id)}`;
      if (action === 'remove') {
        if (await command(entry, { method: 'DELETE', auth })) await done(T.removed.replace('{title}', item.title));
      } else if (action === 'booked') {
        if (await command(entry, { method: 'PATCH', body: { reservation: 'booked' }, auth }))
          await done(T.markedBooked.replace('{title}', item.title));
      } else if (action === 'attach') {
        const trip = state.data.trips.find(t => t.id === button.dataset.trip);
        if (await command(entry + '/attach', { body: { tripId: trip.id }, auth }))
          await done(T.attached.replace('{title}', item.title).replace('{name}', trip.name));
      } else if (action === 'detach') {
        const path = `/trips/${encodeURIComponent(button.dataset.trip)}/visits/${encodeURIComponent(id)}/detach`;
        if (await command(path, { auth })) await done(T.detached.replace('{title}', item.title));
      }
    });
  });

  // ---- Something of one's own, written by hand -------------------------------------------------------------------

  addForm.addEventListener('submit', e => {
    e.preventDefault();
    hide();
    const f = new FormData(addForm);
    const part = name => String(f.get(name) || '').trim() || null;
    const minutes = part('duration');
    const entry = {
      title: part('title') || '',
      kind: part('kind') || 'other',
      day: part('day') || '',
      time: part('time'),
      ...(minutes ? { duration: Number(minutes) } : {}),
      place: part('place') ? { name: part('place') } : null,
      note: part('note'),
      url: part('url'),
    };
    busy(addForm.querySelector('button[type=submit]'), async () => {
      if (!(await command('/agenda/entries', { body: entry, auth }))) return;
      addForm.reset();
      state.anchor = entry.day < today() ? today() : entry.day;
      state.mode = 'list';
      await load();
      show('ok', esc(T.added.replace('{title}', entry.title).replace('{day}', long(entry.day))));
    });
  });

  // ---- Things to do around a place, on a day -----------------------------------------------------------------------

  let activities = [];
  findForm.addEventListener('submit', e => {
    e.preventDefault();
    hide();
    const f = new FormData(findForm);
    const place = String(f.get('place') || '').trim();
    const d = String(f.get('day') || '') || today();
    busy(findForm.querySelector('button[type=submit]'), async () => {
      const point = await window.AkosteMap.locate(place);
      if (!point) return void show('error', esc(T.placeNotFound.replace('{place}', place)));
      const query = `?lat=${point.latitude}&lng=${point.longitude}&place=${encodeURIComponent(place)}&from=${d}&to=${d}&lang=${T.locale.slice(0, 2)}`;
      const { status, data } = await S.call('/activities' + query, { auth }).catch(() => ({ status: 0 }));
      if (status === 401) return void (location.href = '../login/' + S.keep);
      if (status !== 200 || !data) {
        const error = data && data.error;
        return void show('error', esc((error && T.errors[error]) || failure(status)));
      }
      activities = [
        ...data.events.map(x => ({ ...x, pack: 'events' })),
        ...data.sights.map(x => ({ ...x, pack: 'sights', time: null })),
      ];
      found.innerHTML = activities.length
        ? `<ul class="agenda-items">${activities.map(activityHtml).join('')}</ul>
           <p class="hint">${esc(T.credit.replace('{name}', data.source.name).replace('{licence}', data.source.licence))}</p>`
        : `<p class="muted">${esc(T.nothingFound)}</p>`;
    });
  });

  function activityHtml(item) {
    const kind = KINDS.includes(item.kind) ? item.kind : 'activity';
    const hours = item.pack === 'sights' ? (item.openDays || []).find(o => o.day === item.day) : null;
    const when = [
      long(item.day),
      item.time,
      hours ? T.open.replace('{opens}', hours.opens || '').replace('{closes}', hours.closes || '') : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const url = link(item.url);
    return `<li class="agenda-item k-${kind} planned" data-activity="${esc(item.id)}">
      <p class="agenda-line"><strong>${esc(item.title)}</strong></p>
      <p class="muted">${esc(T.kinds[kind])} · ${esc(when)}${item.distanceKm != null ? ` · ${esc(T.away.replace('{km}', item.distanceKm))}` : ''}</p>
      ${item.summary ? longText('p', 'muted', item.summary) : ''}
      <p class="agenda-acts">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(T.openLink)}</a>` : ''}
        <button type="button" class="pill-btn primary" data-keep="${esc(item.id)}">${esc(T.addToCalendar)}</button>
        <button type="button" class="pill-btn" data-pass="${esc(item.id)}">${esc(T.pass)}</button></p>
    </li>`;
  }

  found.addEventListener('click', e => {
    const pass = e.target.closest('[data-pass]');
    if (pass) return void pass.closest('li').remove();
    const keep = e.target.closest('[data-keep]');
    if (!keep) return;
    hide();
    const item = activities.find(a => a.id === keep.dataset.keep);
    const place = item.place && Number.isFinite(item.place.lat) && Number.isFinite(item.place.lng) ? item.place : null;
    const entry = {
      title: item.title.slice(0, 120),
      kind: KINDS.includes(item.kind) ? item.kind : 'activity',
      day: item.day,
      time: item.time || null,
      place,
      note: item.summary ? item.summary.slice(0, 2000) : null,
      url: link(item.url),
      source: { provider: 'DATAtourisme', externalId: String(item.id) },
    };
    busy(keep, async () => {
      if (!(await command('/agenda/entries', { body: entry, auth }))) return;
      keep.closest('li').innerHTML =
        `<p class="pill ok" data-added>${esc(T.added.replace('{title}', item.title).replace('{day}', long(item.day)))}</p>`;
      await load();
    });
  });

  // ---- One link for a calendar application: the entries and every trip ----------------------------------------------

  async function showLink(renew) {
    let answer = renew
      ? await command('/agenda/calendar-link/renew', { auth })
      : await S.call('/agenda/calendar-link', { auth }).then(
          r => (r.status === 200 ? { result: r.data } : { failed: r.status }),
          () => ({ failed: 0 }),
        );
    if (!answer) return;
    if (answer.failed !== undefined) return void show('error', esc(failure(answer.failed)));
    // No link yet: the first one is made on the person's gesture, as a renewal is.
    if (!answer.result.url) answer = await command('/agenda/calendar-link/renew', { auth });
    if (!answer || !answer.result.url) return;
    const url = new URL(answer.result.url, new URL(S.api).origin).href;
    linkBox.innerHTML = `<div class="trip-copy"><input type="text" id="calendar-url" readonly aria-label="${esc(T.calendar)}" value="${esc(url)}" /><button type="button" class="pill-btn" data-action="copy">${esc(T.copy)}</button></div>
      <p><a class="pill-btn primary" href="${esc(url.replace(/^https?:/, 'webcal:'))}" data-subscribe>${esc(T.subscribe)}</a>
      <button type="button" class="link-btn" data-action="renew">${esc(T.renewCalendar)}</button></p>
      <p class="hint">${esc(T.calendarPrivate)}</p>`;
    if (renew) show('ok', esc(T.calendarRenewed));
  }

  linkBox.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button) return;
    hide();
    if (button.dataset.action === 'show') return void busy(button, () => showLink(false));
    if (button.dataset.action === 'renew') {
      if (confirm(T.confirmRenew)) busy(button, () => showLink(true));
      return;
    }
    if (button.dataset.action === 'copy') {
      const input = document.getElementById('calendar-url');
      input.select();
      if (!navigator.clipboard) return void show('notice', esc(T.copyByHand));
      navigator.clipboard.writeText(input.value).then(
        () => show('ok', esc(T.copied)),
        () => show('notice', esc(T.copyByHand)),
      );
    }
  });

  findForm.elements.day.value = today();
  addForm.elements.day.value = today();
  load();
})();
