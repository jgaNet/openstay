// A room type's page: the establishment and the type (GET /establishments/{e}, GET /establishments/{e}/room-types/{t}),
// the price of one room for anyone (GET /listings/{unit}/price, a unit being an ordinary listing), then, signed in,
// the stay of several rooms: the allotment names that many free units (POST /room-types/{t}/allotments), each is held
// (POST /holds) and quoted (POST /quotes) as any listing, all together or none — a refusal releases the holds already
// taken — and the rooms are booked one by one (POST /bookings), landing on the bookings page. The page decides
// nothing: what the establishment or the calendar refuses comes back by the rule's name.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy, reason } = S.page({ T, alertBox, loginHref: '../login/' });
  const money = (c, cur) => S.money(c, cur, T.locale);
  const when = iso => S.when(iso, T.locale);
  const esc = S.esc;
  const [establishmentId, typeId] = location.hash.replace(/^#/, '').split('/').map(decodeURIComponent);
  const form = document.getElementById('stay');
  const F = form.elements;
  const plural = (n, word) => `${n} ${n > 1 ? word : word.replace(/s$/, '')}`;
  // The rooms of a stay are held together, ten at most, and count as one of the traveller's stays (group holds).
  const MAX_ROOMS = 10;
  let establishment = null;
  let type = null;
  let stay = null; // { allotmentId, holds: [{ unitId, holdId }], quotes: [quote] }

  if (!S.api && !S.demo) return (show('notice', T.prelaunch), (form.hidden = true));
  if (S.demo) show('notice', T.demo);
  if (!establishmentId || !typeId) return show('error', T.noId);
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  for (const k of ['checkIn', 'checkOut', 'guests', 'rooms']) if (S.params.get(k)) F[k].value = S.params.get(k);
  F.rooms.max = MAX_ROOMS;
  const today = new Date().toISOString().slice(0, 10);
  F.checkIn.min = today;
  F.checkOut.min = today;

  // Another type of the same establishment is the same page under another hash.
  window.addEventListener('hashchange', () => location.reload());
  load();

  async function load() {
    const box = document.getElementById('room');
    const base = '/establishments/' + encodeURIComponent(establishmentId);
    // The texts in the page's language when the hotel has them, else in their own (ADR 126).
    const language = T.locale;
    const [e, t] = await Promise.all([
      S.call(base, { language }),
      S.call(base + '/room-types/' + encodeURIComponent(typeId), { language }),
    ]);
    if (e.status === 404 || t.status === 404)
      return ((box.innerHTML = `<p class="alert error">${T.notFound}</p>`), (form.hidden = true));
    if (e.status !== 200 || t.status !== 200)
      return ((box.innerHTML = `<p class="alert error">${T.network}</p>`), (form.hidden = true));
    establishment = e.data;
    type = t.data;
    const units = type.unitIds || [];
    // The photos and the trader are a unit's, an ordinary listing's: the first unit speaks for the type.
    const first = units.length ? await S.call('/listings/' + encodeURIComponent(units[0])) : null;
    const unit = first && first.status === 200 ? first.data : null;
    const photos = (unit && unit.photos) || [];
    // The consumer mediator the unit's professional host names (terms, article 6.9), shown only as an https link.
    const mediator =
      unit && unit.trader && unit.trader.mediator && /^https:\/\//.test(unit.trader.mediator.website)
        ? unit.trader.mediator
        : null;
    document.title = `${type.name} — ${establishment.name} — Akoste`;
    // A hotel's address is public: its exact point, the establishment's, or its first room's when the API has only that.
    const place = type.location || establishment.location || (unit && unit.location) || null;
    const others = (establishment.roomTypes || []).filter(x => x.id !== type.id);
    const facts = [
      plural(type.capacity, T.guests),
      `${money(type.nightlyPrice, type.currency || establishment.currency)} ${T.perNight}`,
      `<span id="units-fact">${plural(units.length, T.units)}</span>`,
      unit && unit.cancellationPolicy ? T.policy[unit.cancellationPolicy] || unit.cancellationPolicy : '',
    ].filter(Boolean);
    box.innerHTML = `
      <div class="listing-head"><div>
        <p class="kicker">${T.hotel} · <b>${esc(establishment.name)}</b></p>
        <h1>${esc(type.name)}</h1>
        <p class="muted">${esc(establishment.city)}${establishment.country ? ', ' + esc(establishment.country) : ''}</p>
      </div></div>
      ${establishment.status !== 'published' ? `<p class="alert notice">${T.notPublished}</p>` : ''}
      ${
        photos.length
          ? `<div class="gallery"><a class="gallery-main" href="${esc(S.followable(photos[0].url) || '#')}" target="_blank" rel="noopener"><img src="${esc(photos[0].url)}" alt="${esc(type.name)}" /></a>${
              photos.length > 1
                ? `<div class="gallery-thumbs">${photos
                    .slice(1)
                    .map(
                      ph =>
                        `<a href="${esc(S.followable(ph.url) || '#')}" target="_blank" rel="noopener"><img src="${esc(ph.url)}" alt="" loading="lazy" /></a>`,
                    )
                    .join('')}</div>`
                : ''
            }</div>`
          : `<div class="cover listing-cover"><svg aria-hidden="true"><use href="#sc-city"/></svg></div>`
      }
      <p class="desc">${esc(type.description).replace(/\n/g, '<br>')}</p>
      <ul class="facts-list">${facts.map(f => `<li>${f}</li>`).join('')}</ul>
      <h3>${T.establishment}</h3>
      ${place ? `<p class="muted">${esc(establishment.address || '')}</p><div class="place-map" id="place-map"></div>` : ''}
      <p class="desc">${esc(establishment.description).replace(/\n/g, '<br>')}</p>
      ${
        others.length
          ? `<h3>${T.otherTypes}</h3><ul class="facts-list">${others
              .map(
                x =>
                  `<li><a href="${location.search}#${encodeURIComponent(establishmentId)}/${encodeURIComponent(x.id)}">${esc(x.name)}</a> · ${plural(x.capacity, T.guests)} · ${money(x.nightlyPrice, x.currency || establishment.currency)} ${T.perNight}</li>`,
              )
              .join('')}</ul>`
          : ''
      }
      <section class="auth-card trust">
        <h3>${T.trust.title}</h3>
        <ul class="trust-list">
          <li class="ok">${T.trust.held}</li>
          <li class="ok">${T.trust.hidden}</li>
          <li class="${unit && unit.trader ? 'ok' : 'no'}">${unit && unit.trader ? T.trust.trader.replace('{name}', esc(unit.trader.legalName)).replace('{number}', esc(unit.trader.registrationNumber)) : T.trust.traderUnknown}</li>
          ${mediator ? `<li class="ok">${T.trust.mediator.replace('{name}', () => esc(mediator.name)).replace('{website}', () => `<a href="${esc(mediator.website)}" target="_blank" rel="noopener">${esc(mediator.website)}</a>`)}</li>` : ''}
          <li class="ok">${T.trust.claim}</li>
        </ul>
        <p class="alert notice trust-rule">${T.trust.never}</p>
      </section>`;
    if (place && window.AkosteMap)
      window.AkosteMap.place(document.getElementById('place-map'), {
        ...place,
        withinMetres: 0,
        label: esc(establishment.name),
      });
    if (F.checkIn.value && F.checkOut.value) price();
  }

  // ---- the price of the stay, for anyone: one room's, as its unit's, times the rooms -----------------------------
  const priceBox = document.getElementById('price');
  const quoteBox = document.getElementById('quote');
  const rooms = () => Math.max(1, Math.min(MAX_ROOMS, Number(F.rooms.value || 1)));
  const guestsPerRoom = () => Math.ceil(Number(F.guests.value || 1) / rooms());
  const ledger = (p, cur) =>
    `<table class="ledger-table tabular"><tbody>${(p.lines || []).map(l => `<tr class="${l.for === 'platform' ? 'zero' : ''}"><td>${esc(S.lineLabel(l.label, T.locale))}</td><td>${money(l.amount, cur)}</td></tr>`).join('')}<tr class="total"><td>${T.total}</td><td>${money(p.total, cur)}</td></tr></tbody></table>`;

  async function price() {
    // On the examples, the notice that this is one stays.
    if (!S.demo) hide();
    stay = null;
    quoteBox.hidden = true;
    const units = (type && type.unitIds) || [];
    if (!units.length) return (priceBox.innerHTML = `<p class="alert notice">${T.noUnits}</p>`);
    if (guestsPerRoom() > type.capacity)
      return (priceBox.innerHTML = `<p class="alert error">${T.tooManyPerRoom.replace('{n}', type.capacity)}</p>`);
    priceBox.innerHTML = `<p class="muted">${T.loading}</p>`;
    const q = new URLSearchParams({
      checkIn: F.checkIn.value,
      checkOut: F.checkOut.value,
      guests: String(guestsPerRoom()),
    });
    // The price of a room is a free unit's: the units free on every night, read on their own calendars.
    const calendars = await Promise.all(
      units.map(u =>
        S.call('/listings/' + encodeURIComponent(u) + '/calendar?from=' + F.checkIn.value + '&to=' + F.checkOut.value),
      ),
    );
    const free = units.filter(
      (u, i) =>
        calendars[i].status === 200 && Array.isArray(calendars[i].data) && calendars[i].data.every(n => n.available),
    );
    // How many of the type's rooms are free on every night asked for, out of all of them.
    const fact = document.getElementById('units-fact');
    if (fact) fact.textContent = T.freeOf.replace('{free}', free.length).replace('{total}', units.length);
    if (free.length < rooms())
      return (priceBox.innerHTML = `<p class="alert error">${free.length ? T.onlyFree.replace('{n}', free.length) : reason('NotEnoughFreeUnits')}</p>`);
    const r = await S.call('/listings/' + encodeURIComponent(free[0]) + '/price?' + q);
    if (r.status !== 200) {
      priceBox.innerHTML = `<p class="alert error">${r.status === 400 && r.data && r.data.error ? reason(r.data.error) : T.network}</p>`;
      return;
    }
    const p = r.data;
    const n = rooms();
    priceBox.innerHTML = `<h3>${T.priceTitle.replace('{nights}', plural(p.nights, T.nights))}</h3>${ledger(p, p.currency)}
      ${n > 1 ? `<p class="total-rooms"><b>${T.timesRooms.replace('{n}', n).replace('{total}', money(p.total * n, p.currency))}</b></p>` : ''}
      <p class="muted small">${T.priceNote}</p>
      <div class="actions"><button class="pill-btn primary" id="hold">${n > 1 ? T.holdRooms.replace('{n}', n) : T.holdRoom}</button></div>
      <p class="muted small">${T.holdNote}</p>`;
    document.getElementById('hold').addEventListener('click', e => busy(e.currentTarget, holdRooms));
  }
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!F.checkIn.value || !F.checkOut.value) return show('error', T.needDates);
    if (F.checkOut.value <= F.checkIn.value) return show('error', T.badDates);
    if (Number(F.rooms.value) > MAX_ROOMS) F.rooms.value = MAX_ROOMS;
    const q = new URLSearchParams(S.override ? { api: S.override } : {});
    for (const k of ['checkIn', 'checkOut', 'guests', 'rooms']) q.set(k, F[k].value);
    history.replaceState(null, '', '?' + q + location.hash);
    price();
  });

  // ---- the rooms, signed in: allotted, held and quoted together, or none -----------------------------------------
  // Releasing one hold of a group releases every room of it.
  async function release(holds, auth) {
    if (holds.length)
      await S.call('/holds/' + encodeURIComponent(holds[0].holdId) + '/release', { method: 'POST', auth });
  }
  async function holdRooms() {
    hide();
    if (S.demo) return show('notice', T.demoQuote);
    const auth = S.token.get();
    if (!auth) {
      const next = location.pathname + location.search + location.hash;
      location.href = '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(next);
      return;
    }
    const stayBody = { checkIn: F.checkIn.value, checkOut: F.checkOut.value, guests: guestsPerRoom() };
    const allotted = await command('/room-types/' + encodeURIComponent(typeId) + '/allotments', {
      body: { rooms: rooms(), from: stayBody.checkIn, to: stayBody.checkOut, guests: Number(F.guests.value || 1) },
      auth,
    });
    if (!allotted) return;
    const unitIds = allotted.result.unitIds;
    // Every room held in one decision, all or none, as one of the traveller's stays.
    const held = await command('/holds/together', {
      body: {
        checkIn: stayBody.checkIn,
        checkOut: stayBody.checkOut,
        stays: unitIds.map(listingId => ({ listingId, guests: stayBody.guests })),
      },
      auth,
    });
    if (!held) return;
    const holds = unitIds.map((unitId, i) => ({ unitId, holdId: held.result.holdIds[i] }));
    const quotes = [];
    for (const h of holds) {
      const made = await command('/quotes', { body: { listingId: h.unitId, ...stayBody }, auth });
      if (!made) return release(holds, auth);
      const r = await S.call('/quotes/' + encodeURIComponent(made.result.id), { auth });
      if (r.status !== 200) return (show('error', T.network), release(holds, auth));
      quotes.push(r.data);
    }
    stay = { allotmentId: allotted.result.id, holds, quotes };
    const cur = quotes[0].currency;
    const total = quotes.reduce((s, q) => s + q.total, 0);
    const validUntil = quotes.map(q => q.validUntil).sort()[0];
    quoteBox.hidden = false;
    priceBox.querySelector('#hold').hidden = true;
    quoteBox.innerHTML = `<h3>${quotes.length > 1 ? T.quotesTitle.replace('{n}', quotes.length) : T.quoteTitle}</h3>
      ${quotes.map((q, i) => (quotes.length > 1 ? `<p class="muted small">${T.roomN.replace('{n}', i + 1)}</p>` : '') + ledger(q, cur)).join('')}
      ${quotes.length > 1 ? `<p class="total-rooms"><b>${T.allRooms.replace('{total}', money(total, cur))}</b></p>` : ''}
      <p class="muted small">${T.quoteValid.replace('{when}', when(validUntil))}</p>
      <p class="muted small" id="countdown"></p>
      <div class="actions">
        <button class="pill-btn primary" id="book">${quotes.length > 1 ? T.bookRooms.replace('{n}', quotes.length) : T.book}</button>
        <button class="pill-btn" id="let-go" type="button">${T.letGo}</button>
      </div>
      <p class="muted small">${T.bookNote}</p>`;
    quoteBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
    tick(validUntil);
    document.getElementById('let-go').addEventListener('click', e =>
      busy(e.currentTarget, async () => {
        await release(stay.holds, auth);
        stay = null;
        quoteBox.hidden = true;
        show('ok', T.released);
        price();
      }),
    );
    document.getElementById('book').addEventListener('click', e => busy(e.currentTarget, () => bookAll(auth)));
  }
  async function bookAll(auth) {
    hide();
    const booked = [];
    for (const q of stay.quotes) {
      const made = await command('/bookings', { body: { quoteId: q.id }, auth });
      if (!made) {
        // The rooms booked so far stay booked: the traveller sees them on their bookings and decides.
        if (booked.length) alertBox.insertAdjacentHTML('beforeend', ' ' + T.partlyBooked.replace('{n}', booked.length));
        return;
      }
      booked.push(made.result.id);
    }
    show('ok', T.booked);
    location.href = '../bookings/' + S.keep + '#' + booked[0];
  }
  function tick(until) {
    if (!stay) return;
    const left = Math.max(0, Math.round((new Date(until) - Date.now()) / 1000));
    const el = document.getElementById('countdown');
    if (!el) return;
    el.textContent = left
      ? T.countdown.replace('{m}', Math.floor(left / 60)).replace('{s}', String(left % 60).padStart(2, '0'))
      : T.quoteExpired;
    const book = document.getElementById('book');
    if (book) book.disabled = !left;
    if (left) setTimeout(() => tick(until), 1000);
  }
})();
