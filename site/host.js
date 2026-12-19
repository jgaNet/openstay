// My listings, for a host: each listing's photos, its place, its arrival (the instructions, PUT /listings/{id}/arrival-instructions, and
// the time zone, PUT /listings/{id}/time-zone), and where its verification stands (GET /listings/{id}/verification), the two
// documents to send (POST /listings/{id}/verification-documents, the file as bytes), the request
// (POST /listings/{id}/verification-request), the refusal's reason, the verification's date. The page decides
// nothing: every state and refusal is the API's, in the page's words. The documents are read by an administrator
// only and discarded at the decision (ADR 106); the page says so.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../login/' });
  const esc = S.esc;
  const when = iso => S.when(iso, T.locale);
  const list = document.getElementById('list');

  if (!S.api) return show('notice', T.prelaunch);
  const auth = S.token.get();
  // Back here after signing in, to the listing the link named (`#<listing id>`, the page an assistant gives for the photos).
  const here = location.pathname + location.search + location.hash;
  const login = '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(here);
  if (!auth) return void (location.href = login);
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  load();

  async function load() {
    list.innerHTML = `<p class="muted">${T.loading}</p>`;
    const r = await S.call('/listings/mine', { auth });
    if (r.status === 401) return (S.token.clear(), (location.href = login));
    if (r.status === 403)
      return void (list.innerHTML = `<div class="empty"><p>${T.notAHost}</p><a class="pill-btn primary" href="../signup/?role=host">${T.becomeHost}</a></div>`);
    if (r.status !== 200) return void (list.innerHTML = `<p class="alert error">${T.network}</p>`);
    const units = await unitsOfMyHotels();
    hostPages(r.data, units);
    bookingSources();
    if (!r.data.length) return void (list.innerHTML = `<div class="empty"><p>${T.none}</p></div>`);
    list.innerHTML = '';
    elsewhereFigures();
    for (const l of r.data) {
      const unit = units.get(l.id);
      const card = document.createElement('section');
      // Each listing has a page of its own, #<listing id>: the list shows its cover, its title, its place and its status, and a
      // click opens its page, with everything the host sets on it.
      const active = l.status === 'published' || l.status === 'archived';
      card.className = 'auth-card listing-card' + (active ? '' : ' inactive');
      card.id = 'l-' + l.id;
      card.innerHTML = `<button type="button" class="listing-summary" aria-controls="more-${esc(l.id)}"><span class="summary-cover">${cover(l)}</span><span class="summary-text"><span class="summary-title" title="${esc(l.title)}">${esc(l.title)}</span><span class="summary-where muted">${esc(where(l))}</span><span class="summary-pills">${pills(l)}</span></span></button><div class="listing-more" id="more-${esc(l.id)}"><p class="muted small"><a href="../listing/${S.keep}#${encodeURIComponent(l.id)}">${T.seePage}</a> · <a href="../listing-history/${S.keep}#${encodeURIComponent(l.id)}" data-history>${T.history}</a></p><div class="photos"></div><div class="place-tool"></div><div class="settings-tool"></div><div class="arrival-tool"></div><div class="free-tool"></div><div class="venue-tool"></div><div class="booking-mode-tool"></div><div class="calendars-tool"></div><div class="restrictions-tool"></div><div class="elsewhere-tool"></div><div class="visibility-tool"></div><div class="widget-tool"></div><div class="verification"><p class="muted">${T.loading}</p></div></div>`;
      unfold(card, false);
      // The address bar names the listing, so its page can be kept, sent, and left with the browser's back button.
      card.querySelector('.listing-summary').addEventListener('click', () => {
        if (decodeURIComponent(location.hash.slice(1)) === l.id) return;
        location.hash = encodeURIComponent(l.id);
      });
      list.appendChild(card);
      photos(l, card.querySelector('.photos'));
      // A room of a hotel is placed by its establishment, never on its own (ADR 109).
      if (unit)
        card.querySelector('.place-tool').innerHTML =
          `<p class="muted small">${T.place.unit.replace('{type}', esc(unit.type)).replace('{hotel}', esc(unit.hotel))} <a href="../hotels/${S.keep}">${T.place.toHotels}</a></p>`;
      else place(l, card.querySelector('.place-tool'));
      settings(l, card.querySelector('.settings-tool'));
      arrival(l, card.querySelector('.arrival-tool'));
      freeHosting(l, card.querySelector('.free-tool'));
      bookingMode(l, card.querySelector('.booking-mode-tool'));
      outsideCalendars(l, card.querySelector('.calendars-tool'));
      nightRestrictions(l, card.querySelector('.restrictions-tool'));
      outsideStays(l, card.querySelector('.elsewhere-tool'));
      eventVenue(l, card.querySelector('.venue-tool'));
      visibility(l, card, card.querySelector('.visibility-tool'));
      if (!unit) widget(l, card.querySelector('.widget-tool'));
      verification(l, card.querySelector('.verification'));
    }
    toNamedListing();
  }
  // A listing's page (`#<listing id>`, from a click or a link): that listing alone, open, under a link back to all of them; with
  // no listing named, or one that is not the host's, the list.
  function toNamedListing() {
    const id = decodeURIComponent(location.hash.slice(1));
    const card = id && document.getElementById('l-' + id);
    document.documentElement.classList.toggle('one-listing', !!card);
    allListings.hidden = !card;
    list.querySelectorAll('.listing-card').forEach(each => {
      const it = each === card;
      unfold(each, it);
      each.classList.toggle('named', it);
    });
    if (card) window.scrollTo(0, 0);
  }
  const allListings = document.getElementById('all-listings');
  allListings.href = location.pathname + S.keep;
  allListings.addEventListener('click', e => {
    e.preventDefault();
    history.pushState(null, '', location.pathname + location.search);
    toNamedListing();
  });
  window.addEventListener('popstate', toNamedListing);
  function unfold(card, open) {
    card.classList.toggle('open', open);
    card.querySelector('.listing-summary').setAttribute('aria-expanded', String(open));
    card.querySelector('.listing-more').hidden = !open;
  }
  const where = l => l.city;
  const cover = l => {
    const first = (l.photos || [])[0];
    return first ? `<img src="${esc(first.url)}" alt="" loading="lazy" />` : `<span aria-hidden="true">🏠</span>`;
  };
  window.addEventListener('hashchange', toNamedListing);
  // The rooms of the caller's hotels, each an ordinary listing: listing id → its hotel and its room type.
  async function unitsOfMyHotels() {
    const units = new Map();
    const mine = await S.call('/establishments/mine', { auth });
    if (mine.status !== 200 || !Array.isArray(mine.data)) return units;
    await Promise.all(
      mine.data.flatMap(e =>
        e.roomTypes.map(async t => {
          const r = await S.call(`/establishments/${encodeURIComponent(e.id)}/room-types/${encodeURIComponent(t.id)}`, {
            auth,
          });
          if (r.status === 200) for (const id of r.data.unitIds) units.set(id, { hotel: e.name, type: t.name });
        }),
      ),
    );
    return units;
  }
  // ---- where the home is: placed by its host on the map; travellers see an area until they book -------------------
  function place(l, box) {
    const P = T.place;
    const located = l.location;
    const postalId = `postal-${l.id}`;
    box.innerHTML = `<details><summary>${P.title} <span class="muted small">${located ? P.placed : P.notPlaced}</span></summary><div class="picker"></div><div class="field postal-field"><label for="${esc(postalId)}">${P.postalCode}</label><input id="${esc(postalId)}" name="postalCode" type="text" autocomplete="postal-code" inputmode="text" maxlength="10" /><p class="muted small">${P.postalHint}</p></div><div class="actions"><button class="pill-btn" type="button" disabled>${P.save}</button></div><p class="muted small">${P.note}</p></details>`;
    const details = box.querySelector('details');
    const save = box.querySelector('.actions button');
    // The postal code of its address: found with the address, or written by the host; a search by region reads it.
    const postal = box.querySelector('input[name="postalCode"]');
    postal.value = (located && located.postalCode) || '';
    let point = located ? { latitude: located.latitude, longitude: located.longitude } : null;
    postal.addEventListener('input', () => {
      if (point) save.disabled = false;
    });
    details.addEventListener('toggle', () => {
      if (!details.open || details.dataset.ready) return;
      details.dataset.ready = '1';
      window.AkosteMap.picker(
        box.querySelector('.picker'),
        { ...(located || {}), query: located ? '' : l.city },
        (p, found) => {
          point = p;
          if (found && found.postalCode) postal.value = found.postalCode;
          save.disabled = false;
        },
      );
    });
    save.addEventListener('click', () =>
      busy(save, async () => {
        hide();
        if (!point) return;
        const code = postal.value.trim();
        const made = await command('/listings/' + encodeURIComponent(l.id) + '/location', {
          method: 'PUT',
          body: { ...point, ...(code ? { postalCode: code } : {}) },
          auth,
        });
        if (made) show('ok', P.saved);
      }),
    );
  }
  // ---- the settings (ADR 122): where the home is and what kind of place it is, from Akoste's closed list ----------------
  // Optional; a traveller searches by them. The list and its labels are Akoste's (GET /listing-settings), read once.
  let catalogue = null;
  const settingsList = () =>
    (catalogue =
      catalogue || S.call('/listing-settings', { language: T.locale }).then(r => (r.status === 200 ? r.data : [])));
  function settings(l, box) {
    const G = T.settings;
    const chosen = new Set(l.settings || []);
    const count = () => (chosen.size ? G.count.replace('{n}', chosen.size) : G.none);
    const waiting = (l.proposedSettings || []).map(p => esc(p.wording)).join(', ');
    box.innerHTML = `<details><summary>${G.title} <span class="muted small">· ${count()}</span></summary><p class="muted small">${G.hint}</p><div class="setting-families"><p class="muted">${T.loading}</p></div><div class="actions"><button class="pill-btn" type="button">${G.save}</button></div>
      <p class="muted small setting-waiting" ${waiting ? '' : 'hidden'}>${G.waiting} <span>${waiting}</span></p>
      <details class="setting-propose"><summary class="small">${G.propose}</summary>
        <form class="report-form">
          <div class="field"><label for="sp-${esc(l.id)}">${G.wording}</label><input id="sp-${esc(l.id)}" name="wording" maxlength="40" required /></div>
          <div class="field"><label for="sf-${esc(l.id)}">${G.family}</label><select id="sf-${esc(l.id)}" name="family" required></select></div>
          <p class="muted small">${G.proposeHint}</p>
          <button class="pill-btn" type="submit">${G.send}</button>
        </form>
      </details></details>`;
    const details = box.querySelector('details');
    details.addEventListener('toggle', async () => {
      if (!details.open || details.dataset.ready) return;
      details.dataset.ready = '1';
      const families = await settingsList();
      box.querySelector('select[name="family"]').innerHTML = families
        .map(f => `<option value="${esc(f.family)}">${esc(f.label)}</option>`)
        .join('');
      box.querySelector('.setting-families').innerHTML = families
        .map(
          f =>
            `<fieldset class="setting-family"><legend>${esc(f.label)}</legend><div class="chips-pick">${f.settings
              .map(
                x =>
                  `<label class="chip-pick"><input type="checkbox" value="${esc(x.name)}" ${chosen.has(x.name) ? 'checked' : ''} /><span>${esc(x.label)}</span></label>`,
              )
              .join('')}</div></fieldset>`,
        )
        .join('');
      box.querySelectorAll('input[type="checkbox"]').forEach(input =>
        input.addEventListener('change', () => {
          if (input.checked) chosen.add(input.value);
          else chosen.delete(input.value);
          box.querySelector('summary .muted').textContent = '· ' + count();
        }),
      );
    });
    const save = box.querySelector('.actions button');
    save.addEventListener('click', () =>
      busy(save, async () => {
        hide();
        const made = await command('/listings/' + encodeURIComponent(l.id) + '/settings', {
          method: 'PUT',
          body: { settings: [...chosen] },
          auth,
        });
        if (made) show('ok', G.saved);
      }),
    );
    // A setting the list lacks (ADR 124): proposed in the host's words, shown on the listing at once, searchable once an
    // administrator accepts it or merges it into one of the list.
    const propose = box.querySelector('.setting-propose form');
    propose.addEventListener('submit', event => {
      event.preventDefault();
      const button = propose.querySelector('button');
      busy(button, async () => {
        hide();
        const wording = propose.elements.wording.value.trim();
        const made = await command('/listings/' + encodeURIComponent(l.id) + '/setting-proposals', {
          body: { wording, family: propose.elements.family.value },
          auth,
        });
        if (!made) return;
        l.proposedSettings = [...(l.proposedSettings || []), { wording, family: propose.elements.family.value }];
        const line = box.querySelector('.setting-waiting');
        line.hidden = false;
        line.querySelector('span').textContent = l.proposedSettings.map(p => p.wording).join(', ');
        propose.reset();
        show('ok', G.sent);
      });
    });
  }

  // ---- the arrival: the instructions the traveller of a paid stay reads the day before, and the listing's time zone -----------
  // The instructions are private (ADR 118): the traveller reads them from the day before the arrival, nobody else. The arrival hour
  // is the house rules' "arrival from", read in the listing's time zone: its country's main zone until the host sets another.
  function arrival(l, box) {
    const A = T.arrival;
    const set = l.arrivalInstructions ? A.set : A.notSet;
    box.innerHTML = `<details><summary>${A.title} <span class="muted small">${set}</span></summary>
      <form class="report-form" data-form="instructions">
        <div class="field"><label for="ai-${esc(l.id)}">${A.instructions}</label><textarea id="ai-${esc(l.id)}" name="instructions" rows="5" maxlength="2000">${esc(l.arrivalInstructions || '')}</textarea></div>
        <p class="muted small">${A.hint}</p>
        <button class="pill-btn" type="submit">${A.save}</button>
      </form>
      <form class="report-form" data-form="zone">
        <div class="field"><label for="tz-${esc(l.id)}">${A.zone}</label><input id="tz-${esc(l.id)}" name="timeZone" list="tz-list" value="${esc(l.timeZone || '')}" required /></div>
        <p class="muted small">${l.timeZoneFrom === 'host' ? A.zoneSet : l.timeZoneFrom === 'location' ? A.zoneFound : A.zoneDefault}</p>
        <button class="pill-btn" type="submit">${A.saveZone}</button>
      </form></details>`;
    if (!document.getElementById('tz-list')) {
      const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
      const list = document.createElement('datalist');
      list.id = 'tz-list';
      list.innerHTML = zones.map(z => `<option value="${esc(z)}"></option>`).join('');
      document.body.appendChild(list);
    }
    const instructionsForm = box.querySelector('form[data-form="instructions"]');
    instructionsForm.addEventListener('submit', e => {
      e.preventDefault();
      busy(instructionsForm.querySelector('button'), async () => {
        hide();
        const made = await command('/listings/' + encodeURIComponent(l.id) + '/arrival-instructions', {
          method: 'PUT',
          body: { instructions: instructionsForm.elements.instructions.value },
          auth,
        });
        if (made) show('ok', A.saved);
      });
    });
    const zoneForm = box.querySelector('form[data-form="zone"]');
    zoneForm.addEventListener('submit', e => {
      e.preventDefault();
      busy(zoneForm.querySelector('button'), async () => {
        hide();
        const made = await command('/listings/' + encodeURIComponent(l.id) + '/time-zone', {
          method: 'PUT',
          body: { timeZone: zoneForm.elements.timeZone.value.trim() },
          auth,
        });
        if (made) show('ok', A.zoneSaved);
      });
    });
  }
  const pill = (s, cls) => `<span class="pill ${cls || s}">${esc(T.status[s] || s)}</span>`;
  // Its status, and beside it whether its host left it out of the search (the unlisted-listing storm); an archived one shows no more.
  const pills = l =>
    pill(l.status) + (l.visibility === 'unlisted' && l.status !== 'archived' ? ' ' + pill('unlisted') : '');

  // ---- whether the search shows it: listed, or unlisted and still bookable by anyone with its link; no approval --------------
  // ---- free hosting: no price, each stay a request with an introduction, at most 1 to 14 nights (the free-hosting storm) ----
  function freeHosting(l, box) {
    if (l.status === 'archived') return;
    const F = T.freeHosting;
    const render = () => {
      const free = l.free === true;
      box.innerHTML = `<details><summary>${F.title} <span class="muted small">${free ? F.on : F.off}</span></summary>
        <p class="muted small">${free ? esc(F.explainOn.replace('{n}', l.freeMaxNights)) : F.explainOff}</p>
        <form class="inline"><div class="field"><label for="free-${esc(l.id)}">${F.maxNights}</label><input id="free-${esc(l.id)}" name="maxNights" type="number" min="1" max="14" step="1" value="${free ? l.freeMaxNights : 3}" /></div>
        <div class="field"><label><input type="checkbox" name="cardRequired" ${free && l.freeCardRequired ? 'checked' : ''} /> ${F.cardRequired}</label><p class="muted small">${F.cardNote}</p></div>
        <button class="pill-btn primary" type="submit">${free ? F.save : F.make}</button>${free ? `<button class="pill-btn" type="button" data-paid>${F.paid}</button>` : ''}</form></details>`;
      box.querySelector('details').open = box.dataset.open === '1';
      const send = (button, body) =>
        busy(button, async () => {
          hide();
          const made = await command('/listings/' + encodeURIComponent(l.id) + '/free-hosting', {
            method: 'PUT',
            body,
            auth,
          });
          if (!made) return;
          l.free = body.free;
          l.freeMaxNights = body.free ? body.maxNights : null;
          l.freeCardRequired = body.free ? body.cardRequired : false;
          if (body.free) l.bookingMode = 'request';
          box.dataset.open = '1';
          render();
          show('ok', body.free ? F.done : F.paidDone);
        });
      const form = box.querySelector('form');
      form.addEventListener('submit', e => {
        e.preventDefault();
        send(form.querySelector('button[type=submit]'), {
          free: true,
          maxNights: Number(form.maxNights.value),
          cardRequired: form.cardRequired.checked,
        });
      });
      const paid = box.querySelector('[data-paid]');
      if (paid) paid.addEventListener('click', e => send(e.currentTarget, { free: false }));
    };
    render();
  }

  // ---- the booking mode (the calendar-sync-health storm): instant or on request; a listing that follows outside calendars is advised,
  // never made, to take bookings on request. The advice and its reason are the checklist's (GET /listings/{id}/checklist), in the page's
  // language: the page decides nothing.
  function bookingMode(l, box) {
    if (l.status === 'archived' || l.free === true) return;
    const B = T.bookingMode;
    const render = advice => {
      const request = l.bookingMode === 'request';
      box.innerHTML = `<details><summary>${B.title} <span class="muted small">${request ? B.request : B.instant}</span></summary>
        <p class="alert notice booking-advice" ${advice ? '' : 'hidden'}><strong>${B.advice}</strong> <span>${esc(advice ? advice.reason : '')}</span></p>
        <form class="inline">
          <div class="field"><label><input type="radio" name="mode" value="instant" ${request ? '' : 'checked'} /> ${B.instant}</label><p class="muted small">${B.instantHint}</p></div>
          <div class="field"><label><input type="radio" name="mode" value="request" ${request ? 'checked' : ''} /> ${B.request}</label><p class="muted small">${B.requestHint}</p></div>
          <button class="pill-btn" type="submit">${B.save}</button>
        </form></details>`;
      box.querySelector('details').open = box.dataset.open === '1' || (Boolean(advice) && box.dataset.open !== '0');
      box
        .querySelector('details')
        .addEventListener('toggle', e => (box.dataset.open = e.currentTarget.open ? '1' : '0'));
      const form = box.querySelector('form');
      form.addEventListener('submit', e => {
        e.preventDefault();
        const button = form.querySelector('button');
        busy(button, async () => {
          hide();
          const mode = form.elements.mode.value;
          const made = await command('/listings/' + encodeURIComponent(l.id) + '/booking-mode', {
            method: 'PUT',
            body: { mode },
            auth,
          });
          if (!made) return;
          l.bookingMode = mode;
          box.dataset.open = '1';
          await load();
          show('ok', B.saved);
        });
      });
    };
    const load = async () => {
      const r = await S.call('/listings/' + encodeURIComponent(l.id) + '/checklist', { auth, language: T.locale });
      const step =
        r.status === 200 && Array.isArray(r.data.steps) ? r.data.steps.find(each => each.key === 'rules') : null;
      render(step && step.suggested ? step.suggested : null);
    };
    render(null);
    load().catch(() => {});
  }

  // ---- the outside calendars the listing follows (feature 96, the calendar-sync-health storm): each address, when it was last read,
  // and why its last fetch failed, in words the host can act on (GET /listings/{id}/imported-calendars); the list is replaced at once
  // (PUT /listings/{id}/imported-calendars), one address a line.
  function outsideCalendars(l, box) {
    if (l.status === 'archived') return;
    const C = T.calendars;
    const render = links => {
      const failing = links.filter(each => each.reason).length;
      const summary = !links.length
        ? C.none
        : failing
          ? C.failing.replace('{n}', failing)
          : C.count.replace('{n}', links.length);
      box.innerHTML = `<details><summary>${C.title} <span class="muted small">· ${summary}</span></summary>
        <p class="muted small">${C.hint}</p>
        <ul class="calendar-links">${links
          .map(
            each =>
              `<li><span class="small calendar-url" title="${esc(each.url)}">${esc(each.url)}</span><br /><span class="muted small">${
                each.lastSyncAt ? C.readAt.replace('{when}', esc(when(each.lastSyncAt))) : C.neverRead
              }</span>${each.reason ? `<p class="alert error small">${C.reasons[each.reason] || esc(each.reason)}</p>` : ''}</li>`,
          )
          .join('')}</ul>
        <form class="report-form"><div class="field"><label for="cal-${esc(l.id)}">${C.addresses}</label><textarea id="cal-${esc(l.id)}" name="urls" rows="3">${esc(
          links.map(each => each.url).join('\n'),
        )}</textarea></div><button class="pill-btn" type="submit">${C.save}</button></form></details>`;
      box.querySelector('details').open = box.dataset.open === '1';
      const form = box.querySelector('form');
      form.addEventListener('submit', e => {
        e.preventDefault();
        const button = form.querySelector('button');
        busy(button, async () => {
          hide();
          const urls = form.elements.urls.value
            .split('\n')
            .map(each => each.trim())
            .filter(Boolean);
          const made = await command('/listings/' + encodeURIComponent(l.id) + '/imported-calendars', {
            method: 'PUT',
            body: { urls },
            auth,
          });
          if (!made) return;
          box.dataset.open = '1';
          await load();
          show('ok', C.saved);
        });
      });
    };
    const load = async () => {
      const r = await S.call('/listings/' + encodeURIComponent(l.id) + '/imported-calendars', { auth });
      if (r.status === 200 && Array.isArray(r.data)) render(r.data);
    };
    load().catch(() => {});
  }

  // ---- the restrictions of the nights (the hotel-distribution storm): the least stay from an arrival night, closed to arrival and
  // to departure, read on the listing's calendar for the next 60 days (GET /listings/{id}/calendar), with the nights a hotel's channel
  // manager closed, and set for a range (PUT /listings/{id}/night-restrictions). A stay that does not meet them is refused by the API.
  function nightRestrictions(l, box) {
    if (l.status === 'archived') return;
    const R = T.restrictions;
    const day = offset => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const label = night =>
      [
        night.restrictions && night.restrictions.minNightsFromArrival
          ? R.min.replace('{n}', night.restrictions.minNightsFromArrival)
          : '',
        night.restrictions && night.restrictions.closedToArrival ? R.cta : '',
        night.restrictions && night.restrictions.closedToDeparture ? R.ctd : '',
        night.source === 'channel' ? R.channel : '',
      ]
        .filter(Boolean)
        .join(' · ');
    const render = nights => {
      const marked = nights.filter(night => night.restrictions || night.source === 'channel');
      box.innerHTML = `<details><summary>${R.title} <span class="muted small">· ${
        marked.length ? R.count.replace('{n}', marked.length) : R.none
      }</span></summary>
        <p class="muted small">${R.hint}</p>
        ${
          marked.length
            ? `<table class="ledger-table tabular"><tbody>${marked
                .map(night => `<tr><td>${esc(S.day(night.date, T.locale))}</td><td>${esc(label(night))}</td></tr>`)
                .join('')}</tbody></table>`
            : ''
        }
        <form class="report-form" novalidate>
          <div class="two"><div class="field"><label>${R.from}</label><input type="date" name="from" value="${day(0)}" required /></div>
          <div class="field"><label>${R.to}</label><input type="date" name="to" value="${day(1)}" required /></div></div>
          <div class="field"><label>${R.minNights}</label><input type="number" name="minNights" min="1" max="365" /></div>
          <label class="check"><input type="checkbox" name="cta" /> ${R.closedToArrival}</label>
          <label class="check"><input type="checkbox" name="ctd" /> ${R.closedToDeparture}</label>
          <button class="pill-btn" type="submit">${R.save}</button></form></details>`;
      box.querySelector('details').open = box.dataset.open === '1';
      const form = box.querySelector('form');
      form.addEventListener('submit', e => {
        e.preventDefault();
        const button = form.querySelector('button');
        busy(button, async () => {
          hide();
          const F = form.elements;
          const made = await command('/listings/' + encodeURIComponent(l.id) + '/night-restrictions', {
            method: 'PUT',
            body: {
              from: F.from.value,
              to: F.to.value,
              minNightsFromArrival: F.minNights.value ? Number(F.minNights.value) : null,
              closedToArrival: F.cta.checked,
              closedToDeparture: F.ctd.checked,
            },
            auth,
          });
          if (!made) return;
          box.dataset.open = '1';
          await load();
          show('ok', R.saved);
        });
      });
    };
    const load = async () => {
      const r = await S.call('/listings/' + encodeURIComponent(l.id) + '/calendar?from=' + day(0) + '&to=' + day(60), {
        auth,
      });
      if (r.status === 200 && Array.isArray(r.data)) render(r.data);
    };
    load().catch(() => {});
  }

  // ---- the stays taken elsewhere (the outside-stays storm): those the outside calendars' events made and those recorded by hand
  // (GET /listings/{id}/outside-stays), each completed with what the host knows (PUT /outside-stays/{id}), one recorded by hand
  // cancelled (POST /outside-stays/{id}/cancel), and a new one recorded by hand (POST /listings/{id}/outside-stays). Every refusal is
  // the API's, by its name.
  const CHANNELS = ['airbnb', 'bookingCom', 'vrbo', 'phone', 'direct', 'other'];
  const detailsFields = (E, id, stay) => {
    const v = name => (stay && stay[name] !== null && stay[name] !== undefined ? esc(String(stay[name])) : '');
    const amount = stay && stay.amount !== null && stay.amount !== undefined ? String(stay.amount / 100) : '';
    return `<div class="two"><div class="field"><label for="ch-${id}">${E.channel}</label><select id="ch-${id}" name="channel"><option value="">${E.unknown}</option>${CHANNELS.map(
      c => `<option value="${c}" ${stay && stay.channel === c ? 'selected' : ''}>${E.channels[c]}</option>`,
    ).join(
      '',
    )}</select></div><div class="field"><label for="gn-${id}">${E.guestName}</label><input id="gn-${id}" name="guestName" value="${v('guestName')}" maxlength="100" /></div></div>
      <div class="two"><div class="field"><label for="gs-${id}">${E.guests}</label><input id="gs-${id}" name="guests" type="number" min="1" value="${v('guests')}" /></div><div class="field"><label for="am-${id}">${E.amount}</label><input id="am-${id}" name="amount" type="number" min="0" step="0.01" value="${amount}" /></div><div class="field"><label for="cu-${id}">${E.currency}</label><input id="cu-${id}" name="currency" value="${v('currency')}" maxlength="3" placeholder="EUR" /></div></div>
      <div class="field"><label for="no-${id}">${E.notes}</label><textarea id="no-${id}" name="notes" rows="2">${v('notes')}</textarea></div>`;
  };
  // What the form says, each field null when left empty: completing a stay with an empty field clears it.
  const detailsOf = form => {
    const text = name => form.elements[name].value.trim() || null;
    const number = name => (form.elements[name].value === '' ? null : Number(form.elements[name].value));
    const amount = number('amount');
    return {
      channel: text('channel'),
      guestName: text('guestName'),
      guests: number('guests'),
      amount: amount === null ? null : Math.round(amount * 100),
      currency: text('currency') && text('currency').toUpperCase(),
      notes: text('notes'),
    };
  };
  function outsideStays(l, box) {
    if (l.status === 'archived') return;
    const E = T.elsewhere;
    const render = stays => {
      const standing = stays.filter(each => each.status === 'active');
      box.innerHTML = `<details><summary>${E.title} <span class="muted small">· ${standing.length ? E.count.replace('{n}', standing.length) : E.none}</span></summary>
        <p class="muted small">${E.hint}</p>
        <ul class="calendar-links">${stays
          .map(
            each => `<li data-stay="${esc(each.id)}"><strong>${esc(S.figures(each.checkIn, T.locale))} → ${esc(S.figures(each.checkOut, T.locale))}</strong> <span class="badge">${E.mark}${each.channel ? ' · ' + E.channels[each.channel] : ''}</span>
            <span class="muted small">${E.source[each.source]} · ${E.status[each.status]}${each.guestErased ? ' · ' + E.erased : ''}</span>
            ${
              each.status === 'cancelled'
                ? ''
                : `<form class="report-form complete">${detailsFields(E, esc(each.id), each)}<button class="pill-btn" type="submit">${E.complete}</button>${
                    each.source === 'recorded' && each.status === 'active'
                      ? ` <button class="pill-btn cancel" type="button">${E.cancel}</button>`
                      : ''
                  }</form>`
            }</li>`,
          )
          .join('')}</ul>
        <form class="report-form record"><p><strong>${E.record}</strong></p><div class="two"><div class="field"><label for="from-${esc(l.id)}">${E.from}</label><input id="from-${esc(l.id)}" name="from" type="date" required /></div><div class="field"><label for="to-${esc(l.id)}">${E.to}</label><input id="to-${esc(l.id)}" name="to" type="date" required /></div></div>
        ${detailsFields(E, 'new-' + esc(l.id), null)}<button class="pill-btn" type="submit">${E.recordIt}</button></form></details>`;
      box.querySelector('details').open = box.dataset.open === '1';
      const after = async message => {
        box.dataset.open = '1';
        await load();
        show('ok', message);
      };
      box.querySelectorAll('li[data-stay]').forEach(li => {
        const id = li.dataset.stay;
        const form = li.querySelector('form.complete');
        if (!form) return;
        form.addEventListener('submit', e => {
          e.preventDefault();
          busy(form.querySelector('button[type=submit]'), async () => {
            hide();
            const made = await command('/outside-stays/' + encodeURIComponent(id), {
              method: 'PUT',
              body: detailsOf(form),
              auth,
            });
            if (made) await after(E.completed);
          });
        });
        const cancel = form.querySelector('button.cancel');
        if (cancel)
          cancel.addEventListener('click', () =>
            busy(cancel, async () => {
              hide();
              if (!confirm(E.confirmCancel)) return;
              const made = await command('/outside-stays/' + encodeURIComponent(id) + '/cancel', {
                method: 'POST',
                auth,
              });
              if (made) await after(E.cancelled);
            }),
          );
      });
      const record = box.querySelector('form.record');
      record.addEventListener('submit', e => {
        e.preventDefault();
        busy(record.querySelector('button'), async () => {
          hide();
          const body = { from: record.elements.from.value, to: record.elements.to.value };
          for (const [name, value] of Object.entries(detailsOf(record))) if (value !== null) body[name] = value;
          const made = await command('/listings/' + encodeURIComponent(l.id) + '/outside-stays', {
            method: 'POST',
            body,
            auth,
          });
          if (made) await after(E.recorded);
        });
      });
    };
    const load = async () => {
      const r = await S.call('/listings/' + encodeURIComponent(l.id) + '/outside-stays', { auth });
      if (r.status === 200 && Array.isArray(r.data)) render(r.data);
    };
    load().catch(() => {});
  }

  // ---- the host's settings and figures for the stays taken elsewhere (the outside-stays storm): which channel collects the tourist
  // tax (GET /hosts/me/channels, PUT /hosts/me/channels/{channel}/tourist-tax), what they earned elsewhere in a year
  // (GET /hosts/me/outside-earnings) and the tourist tax they declare (GET /hosts/me/tourist-tax-to-declare).
  function elsewhereFigures() {
    const E = T.elsewhere;
    const box = document.createElement('section');
    box.className = 'auth-card elsewhere-figures';
    // Below the listings, beside the host's other tools: the listings come first on the page.
    document.getElementById('elsewhere-tool').replaceChildren(box);
    const year = String(new Date().getUTCFullYear());
    const money = (amount, currency) => S.money(amount, currency, T.locale);
    const render = (channels, earnings, taxes, asked) => {
      box.innerHTML = `<details><summary>${E.figures}</summary>
        <form class="inline year"><div class="field"><label for="elsewhere-year">${E.year}</label><input id="elsewhere-year" name="year" value="${esc(asked)}" inputmode="numeric" maxlength="4" /></div><button class="pill-btn" type="submit">${E.read}</button></form>
        <h3>${E.earnings}</h3>${
          earnings.length
            ? `<table class="ledger-table tabular"><thead><tr><th>${E.month}</th><th>${E.stays}</th><th>${E.amount}</th></tr></thead><tbody>${earnings
                .map(
                  each =>
                    `<tr><td>${esc(each.month)}</td><td>${each.stays}</td><td>${esc(money(each.amount, each.currency))}</td></tr>`,
                )
                .join('')}</tbody></table><p class="muted small">${E.earningsNote}</p>`
            : `<p class="muted small">${E.noEarnings}</p>`
        }
        <h3>${E.tax}</h3>${
          taxes.length
            ? `<table class="ledger-table tabular"><thead><tr><th>${E.city}</th><th>${E.month}</th><th>${E.nights}</th><th>${E.guestNights}</th><th>${E.amount}</th></tr></thead><tbody>${taxes
                .map(
                  each =>
                    `<tr><td>${esc(each.city)}</td><td>${esc(each.month)}</td><td>${each.nights}</td><td>${each.guestNights}</td><td>${esc(money(each.amount, each.currency))}</td></tr>`,
                )
                .join('')}</tbody></table>`
            : `<p class="muted small">${E.noTax}</p>`
        }
        <h3>${E.collects}</h3><p class="muted small">${E.collectsHint}</p>
        <form class="inline channels">${channels
          .map(
            each =>
              `<div class="field"><label><input type="checkbox" name="${esc(each.channel)}" ${each.collects ? 'checked' : ''} /> ${E.channels[each.channel] || esc(each.channel)}</label></div>`,
          )
          .join('')}<button class="pill-btn" type="submit">${E.saveChannels}</button></form></details>`;
      box.querySelector('details').open = box.dataset.open === '1';
      box.querySelector('form.year').addEventListener('submit', e => {
        e.preventDefault();
        box.dataset.open = '1';
        load(e.currentTarget.elements.year.value.trim()).catch(() => show('error', T.network));
      });
      const form = box.querySelector('form.channels');
      form.addEventListener('submit', e => {
        e.preventDefault();
        busy(form.querySelector('button'), async () => {
          hide();
          for (const each of channels) {
            const collects = form.elements[each.channel].checked;
            if (collects === each.collects) continue;
            const made = await command('/hosts/me/channels/' + encodeURIComponent(each.channel) + '/tourist-tax', {
              method: 'PUT',
              body: { collects },
              auth,
            });
            if (!made) return;
          }
          box.dataset.open = '1';
          await load(asked);
          show('ok', E.channelsSaved);
        });
      });
    };
    const load = async asked => {
      const q = '?year=' + encodeURIComponent(asked);
      const [channels, earnings, taxes] = await Promise.all([
        S.call('/hosts/me/channels', { auth }),
        S.call('/hosts/me/outside-earnings' + q, { auth }),
        S.call('/hosts/me/tourist-tax-to-declare' + q, { auth }),
      ]);
      if (channels.status !== 200) return void box.remove();
      if (earnings.status === 400) show('error', E.badYear);
      render(
        channels.data,
        earnings.status === 200 ? earnings.data : [],
        taxes.status === 200 ? taxes.data : [],
        asked,
      );
    };
    load(year).catch(() => {});
  }

  function visibility(l, card, box) {
    if (l.status === 'archived') return;
    const V = T.visibility;
    const render = () => {
      const unlisted = l.visibility === 'unlisted';
      box.innerHTML = `<details><summary>${V.title} <span class="muted small">${esc(unlisted ? T.status.unlisted : V.listedShort)}</span></summary>
        <p class="muted small">${unlisted ? V.unlisted : V.listed}</p>
        <button class="pill-btn" type="button">${unlisted ? V.list : V.unlist}</button></details>`;
      box.querySelector('details').open = box.dataset.open === '1';
      box.querySelector('button').addEventListener('click', e =>
        busy(e.currentTarget, async () => {
          hide();
          const next = unlisted ? 'listed' : 'unlisted';
          const made = await command('/listings/' + encodeURIComponent(l.id) + '/visibility', {
            method: 'PUT',
            body: { visibility: next },
            auth,
          });
          if (!made) return;
          l.visibility = next;
          box.dataset.open = '1';
          card.querySelector('.summary-pills').innerHTML = pills(l);
          render();
          show('ok', next === 'unlisted' ? V.unlistedDone : V.listedDone);
        }),
      );
    };
    render();
  }

  // ---- the host's page, the direct channel (the direct-channel storm): one address of their own, /h/<name>, for their homes and
  // for each organisation they own or manage; opened, renamed, and the listings it shows picked, in order (GET /host-pages/mine,
  // POST /host-pages, PUT /host-pages/{id}/name, PUT /host-pages/{id}/listings). Homes only: a hotel's rooms are not offered.
  const hostPageBox = document.getElementById('host-page-tool');
  const pageLink = name => new URL(T.hostPage.path + encodeURIComponent(name), location.href).href;
  async function hostPages(listings, units) {
    if (!hostPageBox) return;
    const H = T.hostPage;
    const [p, o] = await Promise.all([S.call('/host-pages/mine', { auth }), S.call('/organisations/mine', { auth })]);
    if (p.status !== 200) return void (hostPageBox.innerHTML = '');
    const pages = p.data;
    const organisations = o.status === 200 && Array.isArray(o.data) ? o.data : [];
    const homes = listings.filter(l => !units.has(l.id) && l.status !== 'archived');
    const ownersListings = page =>
      homes.filter(l => (page.owner.kind === 'organisation' ? l.organisationId === page.owner.id : !l.organisationId));
    const ownerName = page =>
      page.owner.kind === 'organisation'
        ? (organisations.find(x => x.id === page.owner.id) || { name: H.organisation }).name
        : H.mine;
    const withoutPage = [
      ...(pages.some(x => x.owner.kind === 'account') ? [] : [{ value: '', label: H.mine }]),
      ...organisations
        .filter(x => !pages.some(page => page.owner.kind === 'organisation' && page.owner.id === x.id))
        .map(x => ({ value: x.id, label: x.name })),
    ];
    hostPageBox.innerHTML = `<section class="auth-card"><h2>${H.title}</h2><p class="muted small">${H.explain}</p><div class="pages"></div><div class="open"></div></section>`;
    const list = hostPageBox.querySelector('.pages');
    for (const page of pages) {
      const box = document.createElement('div');
      box.className = 'host-page';
      list.appendChild(box);
      const render = () => {
        const shown = new Set(page.picked ? page.listingIds : page.shownListingIds);
        const order = [
          ...(page.picked ? page.listingIds : page.shownListingIds),
          ...ownersListings(page)
            .map(l => l.id)
            .filter(id => !shown.has(id)),
        ];
        const byId = new Map(ownersListings(page).map(l => [l.id, l]));
        const rows = order
          .filter(id => byId.has(id))
          .map(
            id =>
              `<li><label><input type="checkbox" name="pick" value="${esc(id)}" ${shown.has(id) ? 'checked' : ''} /> ${esc(byId.get(id).title)} <span class="muted small">${esc(T.status[byId.get(id).status] || byId.get(id).status)}</span></label></li>`,
          )
          .join('');
        box.innerHTML = `<h3>${esc(ownerName(page))}</h3>
          <p><a href="${esc(pageLink(page.name))}" target="_blank" rel="noopener" class="page-link">${esc(pageLink(page.name))}</a> <button type="button" class="linkbtn" data-copy>${H.copy}</button></p>
          <form class="inline rename"><div class="field"><label for="hp-name-${esc(page.id)}">${H.name}</label><input id="hp-name-${esc(page.id)}" name="name" type="text" value="${esc(page.name)}" required /></div><button class="pill-btn" type="submit">${H.rename}</button></form>
          <form class="pick"><p class="muted small">${page.picked ? H.picked : H.notPicked}</p><ul class="trust-list">${rows || `<li class="muted">${H.noHomes}</li>`}</ul><button class="pill-btn primary" type="submit">${H.pick}</button></form>`;
        box.querySelector('[data-copy]').addEventListener('click', async e => {
          try {
            await navigator.clipboard.writeText(pageLink(page.name));
            e.currentTarget.textContent = H.copied;
          } catch {
            /* the link is shown; it can be copied by hand */
          }
        });
        const rename = box.querySelector('form.rename');
        rename.addEventListener('submit', e => {
          e.preventDefault();
          busy(rename.querySelector('button'), async () => {
            hide();
            const name = rename.elements.namedItem('name').value.trim();
            const made = await command('/host-pages/' + encodeURIComponent(page.id) + '/name', {
              method: 'PUT',
              body: { name },
              auth,
            });
            if (!made) return;
            page.name = name;
            render();
            show('ok', H.renamed);
          });
        });
        const pick = box.querySelector('form.pick');
        pick.addEventListener('submit', e => {
          e.preventDefault();
          busy(pick.querySelector('button'), async () => {
            hide();
            const listingIds = [...pick.querySelectorAll('input[name=pick]:checked')].map(x => x.value);
            const made = await command('/host-pages/' + encodeURIComponent(page.id) + '/listings', {
              method: 'PUT',
              body: { listingIds },
              auth,
            });
            if (!made) return;
            page.picked = true;
            page.listingIds = listingIds;
            render();
            show('ok', H.pickedDone);
          });
        });
      };
      render();
    }
    if (!withoutPage.length) return;
    const open = hostPageBox.querySelector('.open');
    open.innerHTML = `<form class="inline"><div class="field"><label for="hp-open-name">${H.name}</label><input id="hp-open-name" name="name" type="text" required /></div>
      ${withoutPage.length > 1 || withoutPage[0].value ? `<div class="field"><label for="hp-open-owner">${H.owner}</label><select id="hp-open-owner" name="owner">${withoutPage.map(x => `<option value="${esc(x.value)}">${esc(x.label)}</option>`).join('')}</select></div>` : ''}
      <button class="pill-btn primary" type="submit">${H.open}</button></form><p class="muted small">${H.nameRule}</p>`;
    const form = open.querySelector('form');
    form.addEventListener('submit', e => {
      e.preventDefault();
      busy(form.querySelector('button'), async () => {
        hide();
        const body = { name: form.elements.namedItem('name').value.trim() };
        const owner = form.owner ? form.owner.value : withoutPage[0].value;
        if (owner) body.organisationId = owner;
        const made = await command('/host-pages', { body, auth });
        if (!made) return;
        show('ok', H.opened.replace('{link}', esc(pageLink(body.name))));
        hostPages(listings, units);
      });
    });
  }

  // ---- where the bookings came from: by month, for each source, the confirmed stays and their nights (the direct-channel storm,
  // GET /hosts/me/booking-sources); the months by the day the stay begins.
  const sourcesBox = document.getElementById('sources-tool');
  async function bookingSources(year = String(new Date().getFullYear())) {
    if (!sourcesBox) return;
    const B = T.sources;
    const r = await S.call('/hosts/me/booking-sources?year=' + encodeURIComponent(year), { auth });
    if (r.status !== 200) return void (sourcesBox.innerHTML = '');
    const order = ['hostPage', 'widget', 'search', 'link', 'assistant'];
    const months = [...new Set(r.data.map(x => x.month))];
    const cell = (month, source) => {
      const x = r.data.find(y => y.month === month && y.source === source);
      return x ? `${x.bookings}<span class="muted small nights">${B.nights.replace('{n}', x.nights)}</span>` : '—';
    };
    const monthName = month =>
      new Date(month + '-01T00:00:00').toLocaleDateString(T.locale, { month: 'long', year: 'numeric' });
    sourcesBox.innerHTML = `<section class="auth-card"><h2>${B.title}</h2><p class="muted small">${B.explain}</p>
      <form class="inline"><div class="field"><label for="sources-year">${B.year}</label><input id="sources-year" name="year" type="number" min="2000" max="9998" value="${esc(year)}" /></div><button class="pill-btn" type="submit">${B.show}</button></form>
      ${
        months.length
          ? `<div class="table-scroll" tabindex="0" role="region" aria-label="${B.title}"><table class="tabular sources-table"><thead><tr><th scope="col">${B.month}</th>${order.map(x => `<th scope="col">${B.source[x]}</th>`).join('')}</tr></thead><tbody>${months.map(m => `<tr><th scope="row">${esc(monthName(m))}</th>${order.map(x => `<td>${cell(m, x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
          : `<p class="muted">${B.none}</p>`
      }</section>`;
    const form = sourcesBox.querySelector('form');
    form.addEventListener('submit', e => {
      e.preventDefault();
      bookingSources(form.year.value);
    });
  }

  // ---- the widget: a frame the host puts on their own site, showing the nights and the price of a stay, whose button opens the
  // listing's page on Akoste in a new tab (the direct-channel storm). Nothing to save: the code is the listing's.
  function widget(l, box) {
    if (l.status !== 'published') return;
    const W = T.widget;
    const src = new URL(
      T.widget.path + '?id=' + encodeURIComponent(l.id) + '&lang=' + (T.locale.startsWith('en') ? 'en' : 'fr'),
      location.href,
    ).href;
    const code = `<iframe src="${src}" width="360" height="300" style="border:0" title="Akoste"></iframe>`;
    box.innerHTML = `<details><summary>${W.title}</summary><p class="muted small">${W.explain}</p>
      <div class="field"><label for="widget-${esc(l.id)}">${W.code}</label><textarea id="widget-${esc(l.id)}" rows="3" readonly>${esc(code)}</textarea></div>
      <button type="button" class="pill-btn">${W.copy}</button> <a href="${esc(src)}" target="_blank" rel="noopener">${W.preview}</a></details>`;
    box.querySelector('button').addEventListener('click', async e => {
      try {
        await navigator.clipboard.writeText(code);
        e.currentTarget.textContent = W.copied;
      } catch {
        box.querySelector('textarea').select();
      }
    });
  }

  // ---- event venue: a place let by the day, 1 to 3 days, on request, with a deposit held on the renter's card (the event-venues storm) ----
  let eventTypes = null;
  async function typesOfEvents() {
    if (!eventTypes) {
      const r = await S.call('/event-types', { language: T.locale });
      eventTypes = r.status === 200 && Array.isArray(r.data) ? r.data : [];
    }
    return eventTypes;
  }
  async function eventVenue(l, box) {
    if (l.status === 'archived') return;
    const E = T.eventVenue;
    const types = await typesOfEvents();
    const render = () => {
      const v = l.eventVenue;
      const taken = v ? v.eventTypes : [];
      box.innerHTML = `<details><summary>${E.title} <span class="muted small">${v ? E.on : E.off}</span></summary>
        <p class="muted small">${v ? esc(E.explainOn.replace('{n}', v.attendees)) : E.explainOff}</p>
        <form class="inline">
          <div class="field"><label for="attendees-${esc(l.id)}">${E.attendees}</label><input id="attendees-${esc(l.id)}" name="attendees" type="number" min="1" max="10000" step="1" value="${v ? v.attendees : 50}" /></div>
          <div class="field"><label for="sleeps-${esc(l.id)}">${E.sleeps}</label><input id="sleeps-${esc(l.id)}" name="sleeps" type="number" min="0" max="16" step="1" value="${v ? v.sleeps : 0}" /><p class="muted small">${E.sleepsNote}</p></div>
          <fieldset class="field"><legend>${E.eventTypes}</legend>${types
            .map(
              t =>
                `<label class="check"><input type="checkbox" name="eventTypes" value="${esc(t.name)}" ${taken.includes(t.name) ? 'checked' : ''} /> ${esc(t.label)}</label>`,
            )
            .join(' ')}</fieldset>
          <div class="field"><label for="deposit-${esc(l.id)}">${E.deposit}</label><input id="deposit-${esc(l.id)}" name="deposit" type="number" min="0" max="3000" step="1" value="${v && v.deposit ? v.deposit / 100 : 0}" /><p class="muted small">${E.depositNote}</p></div>
          <button class="pill-btn primary" type="submit">${v ? E.save : E.make}</button>${v ? `<button class="pill-btn" type="button" data-home>${E.home}</button>` : ''}
        </form></details>`;
      box.querySelector('details').open = box.dataset.open === '1';
      const send = (button, body) =>
        busy(button, async () => {
          hide();
          const made = await command('/listings/' + encodeURIComponent(l.id) + '/event-venue', {
            method: 'PUT',
            body,
            auth,
          });
          if (!made) return;
          l.eventVenue = body.venue
            ? { attendees: body.attendees, sleeps: body.sleeps, eventTypes: body.eventTypes, deposit: body.deposit }
            : null;
          if (body.venue) l.bookingMode = 'request';
          box.dataset.open = '1';
          render();
          show('ok', body.venue ? E.done : E.homeDone);
        });
      const form = box.querySelector('form');
      form.addEventListener('submit', e => {
        e.preventDefault();
        send(form.querySelector('button[type=submit]'), {
          venue: true,
          attendees: Number(form.attendees.value),
          sleeps: Number(form.sleeps.value || 0),
          eventTypes: [...form.querySelectorAll('input[name=eventTypes]:checked')].map(i => i.value),
          deposit: Math.round(Number(form.deposit.value || 0) * 100),
        });
      });
      const home = box.querySelector('[data-home]');
      if (home) home.addEventListener('click', e => send(e.currentTarget, { venue: false }));
    };
    render();
  }

  function visibility(l, card, box) {
    if (l.status === 'archived') return;
    const V = T.visibility;
    const render = () => {
      const unlisted = l.visibility === 'unlisted';
      box.innerHTML = `<details><summary>${V.title} <span class="muted small">${esc(unlisted ? T.status.unlisted : V.listedShort)}</span></summary>
        <p class="muted small">${unlisted ? V.unlisted : V.listed}</p>
        <button class="pill-btn" type="button">${unlisted ? V.list : V.unlist}</button></details>`;
      box.querySelector('details').open = box.dataset.open === '1';
      box.querySelector('button').addEventListener('click', e =>
        busy(e.currentTarget, async () => {
          hide();
          const next = unlisted ? 'listed' : 'unlisted';
          const made = await command('/listings/' + encodeURIComponent(l.id) + '/visibility', {
            method: 'PUT',
            body: { visibility: next },
            auth,
          });
          if (!made) return;
          l.visibility = next;
          box.dataset.open = '1';
          card.querySelector('.summary-pills').innerHTML = pills(l);
          render();
          show('ok', next === 'unlisted' ? V.unlistedDone : V.listedDone);
        }),
      );
    };
    render();
  }

  // ---- the photos: in order, the first is the cover; added from a file or from an address, moved, removed ---------
  function photos(l, box) {
    const P = T.photos;
    const items = l.photos || [];
    box.innerHTML = `<h3>${P.title} <span class="muted small">${P.count.replace('{n}', items.length)}</span></h3>
      ${items.length ? `<ul class="photo-grid">${items.map((ph, i) => `<li class="${i === 0 ? 'cover' : ''}"><img src="${esc(ph.url)}" alt="" loading="lazy" />${i === 0 ? `<span class="badge">${P.cover}</span>` : ''}<div class="photo-actions">${i > 0 ? `<button type="button" data-move="${esc(ph.id)}" data-dir="-1" aria-label="${P.left}">←</button>` : ''}${i < items.length - 1 ? `<button type="button" data-move="${esc(ph.id)}" data-dir="1" aria-label="${P.right}">→</button>` : ''}<button type="button" data-remove="${esc(ph.id)}" aria-label="${P.remove}">✕</button></div></li>`).join('')}</ul>` : `<p class="muted small">${P.none}</p>`}
      <p class="muted small">${P.hint}</p>
      <div class="photo-add">
        <form class="inline" data-add="url"><div class="field"><label>${P.fromUrl}</label><input name="url" type="url" placeholder="https://…" required /></div><button class="pill-btn" type="submit">${P.add}</button></form>
        <form class="inline" data-add="file"><div class="field"><label>${P.fromFile}</label><input name="file" type="file" accept="image/jpeg,image/png,image/webp" multiple required /></div><button class="pill-btn" type="submit">${P.add}</button></form>
      </div>
      <p class="muted small">${P.rule}</p>`;
    const reload = async () => {
      const r = await S.call('/listings/' + encodeURIComponent(l.id), { auth });
      if (r.status !== 200) return;
      photos(r.data, box);
      // The cover is the first photo: the card's summary follows a move or a removal.
      const summary = box.closest('.listing-card')?.querySelector('.summary-cover');
      if (summary) summary.innerHTML = cover(r.data);
    };
    box.querySelectorAll('form[data-add]').forEach(f =>
      f.addEventListener('submit', e => {
        e.preventDefault();
        busy(f.querySelector('button'), async () => {
          hide();
          let made;
          if (f.dataset.add === 'url') {
            made = await command('/listings/' + encodeURIComponent(l.id) + '/photos/from-url', {
              body: { url: f.elements.url.value.trim() },
              auth,
            });
          } else {
            const files = [...f.elements.file.files];
            if (!files.length) return;
            const room = 20 - items.length;
            if (files.length > room) return show('error', P.room.replace('{n}', Math.max(room, 0)));
            return addFiles(files);
          }
          if (!made) return;
          show('ok', P.added);
          reload();
        });
      }),
    );
    // Several files, one after the other, in the order chosen: each its own command, each refusal kept with the file's name; the
    // photos that went in stay in, and the page says which did not and why.
    async function addFiles(files) {
      const refused = [];
      let added = 0;
      for (const [i, file] of files.entries()) {
        if (files.length > 1) show('notice', P.sending.replace('{i}', i + 1).replace('{n}', files.length));
        if (file.size > 10485760) {
          refused.push([file.name, T.errors.InvalidPhotoSize]);
          continue;
        }
        const made = await command(
          '/listings/' + encodeURIComponent(l.id) + '/photos?name=' + encodeURIComponent(file.name),
          { raw: await file.arrayBuffer(), auth, quiet: true },
        );
        if (!made) return;
        if (made.status === 'SUCCESS') added++;
        else refused.push([file.name, made.message]);
      }
      if (!refused.length) show('ok', added === 1 ? P.added : P.addedMany.replace('{n}', added));
      else
        show(
          'error',
          `${P.addedSome.replace('{n}', added)}<ul>${refused.map(([name, why]) => `<li><strong>${esc(name)}</strong> — ${why}</li>`).join('')}</ul>`,
        );
      if (added) reload();
    }
    box.querySelectorAll('button[data-move]').forEach(b =>
      b.addEventListener('click', () =>
        busy(b, async () => {
          hide();
          const ids = items.map(ph => ph.id);
          const i = ids.indexOf(b.dataset.move);
          const j = i + Number(b.dataset.dir);
          [ids[i], ids[j]] = [ids[j], ids[i]];
          const made = await command('/listings/' + encodeURIComponent(l.id) + '/photos/order', {
            method: 'PUT',
            body: { photoIds: ids },
            auth,
          });
          if (made) reload();
        }),
      ),
    );
    box.querySelectorAll('button[data-remove]').forEach(b =>
      b.addEventListener('click', () =>
        busy(b, async () => {
          hide();
          const made = await command(
            '/listings/' + encodeURIComponent(l.id) + '/photos/' + encodeURIComponent(b.dataset.remove) + '/remove',
            { body: {}, auth },
          );
          if (made) {
            show('ok', P.removed);
            reload();
          }
        }),
      ),
    );
  }

  async function verification(l, box) {
    const r = await S.call('/listings/' + encodeURIComponent(l.id) + '/verification', { auth });
    if (r.status !== 200) return void (box.innerHTML = `<p class="alert error">${T.network}</p>`);
    const v = r.data;
    const docs = kind => v.documents.find(d => d.kind === kind);
    const docLine = d =>
      d
        ? `<span class="doc-ok">✓ ${esc(d.name)} · ${Math.max(1, Math.round(d.size / 1024))} ko</span>`
        : `<span class="muted">${T.notSent}</span>`;
    let head = '';
    if (v.status === 'verified')
      head = `<p>${pill('verified', 'ver-verified')} ${T.verifiedOn.replace('{when}', when(v.verifiedAt))}</p><p class="muted small">${T.verifiedNote}</p>`;
    else if (v.status === 'pending')
      head = `<p>${pill('pending', 'ver-pending')} ${T.pendingSince.replace('{when}', when(v.requestedAt))}</p><p class="muted small">${T.pendingNote}</p>`;
    else if (v.status === 'refused')
      head = `<p>${pill('refused', 'ver-refused')} ${T.refusedOn.replace('{when}', when(v.refusedAt))}</p><p class="alert notice"><b>${T.reason}</b> ${esc(v.refusalReason)}</p><p class="muted small">${T.refusedNote}</p>`;
    else head = `<p>${pill('none', 'ver-none')} ${T.noneYet}</p><p class="muted small">${T.why}</p>`;
    const canSend = v.status === 'none' || v.status === 'refused';
    const sender = kind => `
      <div class="doc-row">
        <div><b>${T.kinds[kind]}</b><div class="muted small">${T.kindHints[kind]}</div><div class="doc-state" data-kind="${kind}">${docLine(docs(kind))}</div></div>
        <form class="doc-form" data-kind="${kind}"><input type="file" accept="application/pdf,image/jpeg,image/png" required aria-label="${T.kinds[kind]}" /><button class="pill-btn" type="submit">${docs(kind) ? T.replace : T.send}</button></form>
      </div>`;
    box.innerHTML =
      head +
      (canSend
        ? `<div class="docs">${sender('identity')}${sender('home')}</div>
         <p class="muted small">${T.fileRule} ${T.privacy}</p>
         <div class="actions"><button class="pill-btn primary" id="ask-${l.id}" ${docs('identity') && docs('home') ? '' : 'disabled'}>${T.ask}</button></div>`
        : v.status === 'pending'
          ? `<ul class="trust-list">${v.documents.map(d => `<li class="ok">${esc(T.kinds[d.kind] || d.kind)} : ${esc(d.name)} (${when(d.sentAt)})</li>`).join('')}</ul>`
          : '');
    box.querySelectorAll('.doc-form').forEach(f =>
      f.addEventListener('submit', e => {
        e.preventDefault();
        const kind = f.dataset.kind;
        const file = f.querySelector('input').files[0];
        if (!file) return;
        busy(f.querySelector('button'), async () => {
          hide();
          if (file.size > 5242880) return show('error', T.errors.InvalidVerificationDocumentSize);
          const bytes = await file.arrayBuffer();
          const made = await command(
            '/listings/' +
              encodeURIComponent(l.id) +
              '/verification-documents?kind=' +
              kind +
              '&name=' +
              encodeURIComponent(file.name),
            { raw: bytes, auth },
          );
          if (!made) return;
          show('ok', T.sent.replace('{name}', esc(file.name)));
          verification(l, box);
        });
      }),
    );
    document.getElementById('ask-' + l.id)?.addEventListener('click', e =>
      busy(e.currentTarget, async () => {
        hide();
        const made = await command('/listings/' + encodeURIComponent(l.id) + '/verification-request', {
          body: {},
          auth,
        });
        if (!made) return;
        show('ok', T.asked);
        verification(l, box);
      }),
    );
  }
})();
