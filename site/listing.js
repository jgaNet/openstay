// A listing's page: what the host declared (GET /listings/{id}), its reviews, the nights (GET /listings/{id}/calendar),
// the price of a stay for anyone (GET /listings/{id}/price), then, signed in, the quote (POST /quotes, read at
// GET /quotes/{id}) and the booking made from it (POST /bookings), which lands on the booking's page. The page
// decides nothing: a stay the listing does not take is refused by the rule's name. A listing of a demo host (an
// example, `example: true`) is badged, its price still read, and no quote is offered: it shows Akoste and cannot be booked.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy, reason } = S.page({ T, alertBox, loginHref: '../login/' });
  const money = (c, cur) => S.money(c, cur, T.locale);
  const day = iso => S.day(iso, T.locale);
  const when = iso => S.when(iso, T.locale);
  const esc = S.esc;
  const id = location.hash.replace(/^#/, '');
  // Where the traveller came from (the direct-channel storm): a host's page, a host's widget or the search, as the link that
  // brought them says; anything else, or nothing, is a link. It stays in the address through the price, the sign-in and the
  // card check, and goes with the booking.
  const source = ['hostPage', 'widget', 'search'].includes(S.params.get('source')) ? S.params.get('source') : 'link';
  const form = document.getElementById('stay');
  const F = form.elements;
  const plural = (n, word) => `${n} ${n > 1 ? word : word.replace(/s$/, '')}`;
  let listing = null;
  /** The events a venue may take, with their labels in the reader's language (the event-venues storm). */
  let eventLabels = new Map();
  let quote = null;

  if (!S.api && !S.demo) return (show('notice', T.prelaunch), (form.hidden = true));
  if (S.demo) show('notice', T.demo);
  if (!id) return show('error', T.noId);
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  // The stay asked for on the home page comes in the query string.
  for (const k of ['checkIn', 'checkOut', 'guests', 'children', 'code'])
    if (S.params.get(k)) F[k].value = S.params.get(k);
  const today = new Date().toISOString().slice(0, 10);
  F.checkIn.min = today;
  F.checkOut.min = today;

  load();

  async function load() {
    // Signed in, the host reads their own listing before it is published: the page is then its preview.
    const auth = S.token.get() || undefined;
    const r = await S.call('/listings/' + encodeURIComponent(id), { auth });
    // A token that is no longer good reads the page as anyone does.
    if (r.status === 401 && auth) return (S.token.clear(), load());
    const box = document.getElementById('listing');
    if (r.status === 404 && !auth) {
      const here = location.pathname + location.search + location.hash;
      const login = '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(here);
      box.innerHTML = `<p class="alert error">${T.notFound} <a href="${esc(login)}">${T.signInToPreview}</a></p>`;
      return (form.hidden = true);
    }
    if (r.status === 404) return ((box.innerHTML = `<p class="alert error">${T.notFound}</p>`), (form.hidden = true));
    if (r.status !== 200) return ((box.innerHTML = `<p class="alert error">${T.network}</p>`), (form.hidden = true));
    listing = r.data;
    const l = listing;
    document.title = `${l.title} — Akoste`;
    // An event venue is let by the day for the people it receives, and may sleep some of them (the event-venues storm).
    const venue = l.eventVenue || null;
    if (venue) {
      const types = await S.call('/event-types', { language: T.locale });
      if (types.status === 200 && Array.isArray(types.data))
        eventLabels = new Map(types.data.map(t => [t.name, t.label]));
      F.guests.max = String(venue.attendees);
      if (venue.sleeps > 0 && !F.sleepers) {
        const field = document.createElement('div');
        field.className = 'field';
        field.innerHTML = `<label for="sleepers">${T.venue.sleepers.replace('{n}', venue.sleeps)}</label><input id="sleepers" name="sleepers" type="number" min="0" max="${venue.sleeps}" value="0" />`;
        F.code.closest('.field').before(field);
      }
    }
    const rating =
      l.rating && l.rating.count
        ? `<span class="rate">★ ${l.rating.overall.toLocaleString(T.locale, { maximumFractionDigits: 1 })} <span class="muted">(${plural(l.rating.count, T.reviews)})</span></span>`
        : `<span class="muted">${T.noReviews}</span>`;
    const facts = [
      venue ? T.venue.attendees.replace('{n}', venue.attendees) : plural(l.capacity, T.guests),
      venue ? T.venue.events.replace('{list}', venue.eventTypes.map(t => esc(eventLabels.get(t) || t)).join(', ')) : '',
      venue && venue.deposit ? T.venue.deposit.replace('{amount}', money(venue.deposit, l.currency)) : '',
      // The bedrooms, beds and bathrooms its host counted; none shown while not counted.
      ...['bedrooms', 'beds', 'bathrooms']
        .filter(k => typeof l[k] === 'number')
        .map(k => `${l[k]} ${T.rooms[k][l[k] > 1 ? 1 : 0]}`),
      // A listing hosted for free asks no price: it says so, and how long a stay it takes (the free-hosting storm).
      l.free ? T.free.replace('{n}', l.freeMaxNights) : `${money(l.nightlyPrice, l.currency)} ${T.perNight}`,
      l.free ? '' : l.cleaningFee ? `${T.cleaning} ${money(l.cleaningFee, l.currency)}` : T.noCleaning,
      l.minNights || l.maxNights
        ? T.stayLimits.replace('{min}', l.minNights || 1).replace('{max}', l.maxNights || '∞')
        : '',
      T.policy[l.cancellationPolicy] || l.cancellationPolicy,
      T.mode[l.bookingMode] || l.bookingMode,
      l.verified ? T.verified : '',
    ].filter(Boolean);
    const rules = l.houseRules
      ? [
          l.houseRules.pets ? T.rules.pets : T.rules.noPets,
          l.houseRules.smoking ? T.rules.smoking : T.rules.noSmoking,
          l.houseRules.events ? T.rules.events : T.rules.noEvents,
          T.rules.times.replace('{in}', l.houseRules.checkInFrom).replace('{out}', l.houseRules.checkOutBefore),
        ]
      : [];
    box.innerHTML = `
      <div class="listing-head">
        <div><h1>${esc(l.title)}${l.example ? ` <span class="badge inline-badge">${T.example}</span>` : ''}</h1><p class="muted">${esc(l.city)}, ${esc(l.country)} · ${rating}</p></div>
      </div>
      ${l.example ? `<p class="alert notice">${T.exampleListing}</p>` : ''}
      ${l.status === 'draft' ? `<p class="alert notice">${T.preview}</p>` : l.status !== 'published' ? `<p class="alert notice">${T.notPublished}</p>` : ''}
      ${
        l.photos && l.photos.length
          ? `<div class="gallery"><a class="gallery-main" href="${esc(S.followable(l.photos[0].url) || '#')}" target="_blank" rel="noopener"><img src="${esc(l.photos[0].url)}" alt="${esc(l.title)}" /></a>${
              l.photos.length > 1
                ? `<div class="gallery-thumbs">${l.photos
                    .slice(1)
                    .map(
                      ph =>
                        `<a href="${esc(S.followable(ph.url) || '#')}" target="_blank" rel="noopener"><img src="${esc(ph.url)}" alt="" loading="lazy" /></a>`,
                    )
                    .join('')}</div>`
                : ''
            }</div>`
          : `<div class="cover listing-cover"><svg aria-hidden="true"><use href="#sc-${['sea', 'mount', 'city', 'field'][(l.id.charCodeAt(0) || 0) % 4]}"/></svg></div>`
      }
      <p class="desc">${esc(l.description).replace(/\n/g, '<br>')}</p>
      <ul class="facts-list">${facts.map(f => `<li>${f}</li>`).join('')}</ul>
      ${l.amenities && l.amenities.length ? `<h3>${T.amenities}</h3><ul class="chips-list">${l.amenities.map(a => `<li>${esc(T.amenity[a] || a)}</li>`).join('')}</ul>` : ''}
      <div id="settings"></div>
      ${rules.length ? `<h3>${T.houseRules}</h3><ul class="facts-list">${rules.map(x => `<li>${x}</li>`).join('')}</ul>` : ''}
      ${l.touristTax ? `<p class="muted small">${T.touristTax.replace('{amount}', money(l.touristTax, l.currency))}</p>` : ''}
      ${l.location ? `<h3>${T.where}</h3><div class="place-map" id="place-map"></div>` : ''}
      <section id="reviews"></section>
      <section class="auth-card trust" id="trust"></section>`;
    // The home's point as the API answers it: to within a hundred metres for anyone but its host (ADR 115).
    if (l.location && window.AkosteMap) window.AkosteMap.place(document.getElementById('place-map'), { ...l.location });
    settings();
    trust();
    reviews();
    if (F.checkIn.value && F.checkOut.value) price();
  }

  // ---- where the home is and what kind of place it is (ADR 122), family by family, labelled by Akoste ---------------
  // A setting its host proposed and an administrator has not decided yet is shown too, in the host's words (ADR 124).
  async function settings() {
    const names = listing.settings || [];
    const proposed = listing.proposedSettings || [];
    if (!names.length && !proposed.length) return;
    const r = await S.call('/listing-settings', { language: T.locale });
    if (r.status !== 200) return;
    const box = document.getElementById('settings');
    box.innerHTML = r.data
      .map(f => ({
        label: f.label,
        chosen: [
          ...f.settings.filter(x => names.includes(x.name)).map(x => x.label),
          ...proposed.filter(p => p.family === f.family).map(p => p.wording),
        ],
      }))
      .filter(f => f.chosen.length)
      .map(
        f => `<h3>${esc(f.label)}</h3><ul class="chips-list">${f.chosen.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`,
      )
      .join('');
  }

  // ---- why one can book in confidence: the signals the API has, and what Akoste never does -------------------
  async function trust() {
    const l = listing;
    const box = document.getElementById('trust');
    const host = await S.call('/hosts/' + encodeURIComponent(l.hostId) + '/rating');
    const hostRating =
      host.status === 200 && host.data && host.data.count
        ? T.trust.hostRated
            .replace('{rating}', host.data.overall.toLocaleString(T.locale, { maximumFractionDigits: 1 }))
            .replace('{count}', host.data.count)
        : T.trust.hostNew;
    const items = [
      { ok: true, text: T.trust.held },
      { ok: true, text: T.trust.hidden },
      {
        ok: !!l.verified,
        text: l.verified
          ? T.trust.verified.replace('{when}', l.verifiedAt ? day(l.verifiedAt.slice(0, 10)) : '')
          : T.trust.notVerified,
      },
      {
        ok: !!(l.rating && l.rating.count),
        text: l.rating && l.rating.count ? T.trust.reviewed.replace('{count}', l.rating.count) : T.trust.noReviews,
      },
      { ok: host.status === 200 && host.data && host.data.count > 0, text: hostRating },
      {
        ok: !!l.trader,
        text: l.trader
          ? T.trust.trader
              .replace('{name}', esc(l.trader.legalName))
              .replace('{number}', esc(l.trader.registrationNumber))
          : T.trust.privateHost,
      },
      // The consumer mediator a professional host names (terms, article 6.9): a link to its own site, in a new tab.
      ...(l.trader && l.trader.mediator && /^https:\/\//.test(l.trader.mediator.website)
        ? [
            {
              ok: true,
              text: T.trust.mediator
                .replace('{name}', () => esc(l.trader.mediator.name))
                .replace(
                  '{website}',
                  () =>
                    `<a href="${esc(l.trader.mediator.website)}" target="_blank" rel="noopener">${esc(l.trader.mediator.website)}</a>`,
                ),
            },
          ]
        : []),
      ...(l.registrationNumber
        ? [{ ok: true, text: T.trust.registered.replace('{number}', esc(l.registrationNumber)) }]
        : []),
      { ok: true, text: T.trust.claim },
    ];
    box.innerHTML = `<h3>${T.trust.title}</h3>
      <ul class="trust-list">${items.map(i => `<li class="${i.ok ? 'ok' : 'no'}">${i.text}</li>`).join('')}</ul>
      <p class="alert notice trust-rule">${T.trust.never}</p>
      ${S.demo ? '' : `<div class="contact-host"><p class="muted small">${esc(T.contactHint)}</p><a class="pill-btn" id="contact-host" href="../messages/?listing=${encodeURIComponent(l.id || id)}${S.keep ? '&' + S.keep.slice(1) : ''}">${esc(T.contact)}</a></div>`}
      <details class="report"><summary>${T.trust.report}</summary>
        <form id="report" class="report-form">
          <div class="field"><label for="report-reason">${T.trust.reason}</label>
            <select id="report-reason" name="reason">${Object.entries(T.trust.reasons)
              .map(([k, v]) => `<option value="${k}">${v}</option>`)
              .join('')}</select></div>
          <div class="field"><label for="report-details">${T.trust.details}</label><textarea id="report-details" name="details" rows="3" maxlength="1000"></textarea></div>
          <button class="pill-btn" type="submit">${T.trust.send}</button>
        </form></details>`;
    document.getElementById('report').addEventListener('submit', e => {
      e.preventDefault();
      busy(e.target.querySelector('button'), async () => {
        hide();
        if (S.demo) return show('notice', T.trust.demoReport);
        const auth = S.token.get();
        if (!auth) {
          const next = location.pathname + location.search + location.hash;
          location.href = '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(next);
          return;
        }
        const body = { reason: e.target.elements.reason.value };
        const details = e.target.elements.details.value.trim();
        if (details) body.details = details;
        const made = await command('/listings/' + encodeURIComponent(id) + '/report', { body, auth });
        if (!made) return;
        show('ok', T.trust.reported);
        e.target.closest('details').open = false;
      });
    });
  }

  async function reviews() {
    const r = await S.call('/listings/' + encodeURIComponent(id) + '/reviews');
    if (r.status !== 200 || !Array.isArray(r.data) || !r.data.length) return;
    const avg = x =>
      ((x.cleanliness + x.accuracy + x.communication) / 3).toLocaleString(T.locale, { maximumFractionDigits: 1 });
    document.getElementById('reviews').innerHTML =
      `<h3>${T.reviewsTitle}</h3>` +
      r.data
        .map(
          x =>
            `<article class="review"><div class="muted small">★ ${avg(x)} · ${day(x.createdAt)}</div><p>${esc(x.comment)}</p>${x.reply ? `<p class="reply"><b>${T.hostReply}</b> ${esc(x.reply.text)}</p>` : ''}</article>`,
        )
        .join('');
  }

  // ---- the price of the stay, for anyone ------------------------------------------------------------------------
  const quoteBox = document.getElementById('quote');
  const priceBox = document.getElementById('price');
  const stayQuery = () => {
    const q = new URLSearchParams({
      checkIn: F.checkIn.value,
      checkOut: F.checkOut.value,
      guests: F.guests.value || '1',
    });
    if (F.children.value) q.set('children', F.children.value);
    if (F.sleepers && F.sleepers.value) q.set('sleepers', F.sleepers.value);
    if (F.code.value.trim()) q.set('code', F.code.value.trim());
    return q;
  };
  const ledger = (p, cur) =>
    `<table class="ledger-table tabular"><tbody>${(p.lines || []).map(l => `<tr class="${l.for === 'platform' ? 'zero' : ''}"><td>${esc(S.lineLabel(l.label, T.locale))}</td><td>${money(l.amount, cur)}</td></tr>`).join('')}<tr class="total"><td>${T.total}</td><td>${money(p.total, cur)}</td></tr></tbody></table>`;

  async function price() {
    hide();
    quote = null;
    quoteBox.hidden = true;
    priceBox.innerHTML = `<p class="muted">${T.loading}</p>`;
    const nights = await S.call(
      '/listings/' + encodeURIComponent(id) + '/calendar?from=' + F.checkIn.value + '&to=' + F.checkOut.value,
    );
    const taken =
      nights.status === 200 && Array.isArray(nights.data) ? nights.data.filter(n => !n.available).map(n => n.date) : [];
    const r = await S.call('/listings/' + encodeURIComponent(id) + '/price?' + stayQuery());
    if (r.status !== 200) {
      priceBox.innerHTML = `<p class="alert error">${r.status === 400 && r.data && r.data.error ? reason(r.data.error) : r.status === 400 ? esc(r.data && r.data.message) : T.network}</p>`;
      return;
    }
    const p = r.data;
    priceBox.innerHTML = `<h3>${T.priceTitle.replace('{nights}', plural(p.nights, T.nights))}</h3>${ledger(p, p.currency)}
      <p class="muted small">${T.priceNote} ${T.policy[p.cancellationPolicy] || ''}</p>
      ${taken.length ? `<p class="alert notice">${T.nightsTaken.replace('{dates}', taken.map(day).join(', '))}</p>` : ''}
      ${
        listing && listing.example
          ? `<p class="alert notice">${T.exampleListing}</p>`
          : `<div class="actions"><button class="pill-btn primary" id="ask-quote" ${taken.length ? 'disabled' : ''}>${T.askQuote}</button></div>
      <p class="muted small">${T.quoteNote}</p>`
      }`;
    const ask = document.getElementById('ask-quote');
    if (ask) ask.addEventListener('click', e => busy(e.currentTarget, askQuote));
  }
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!F.checkIn.value || !F.checkOut.value) return show('error', T.needDates);
    if (F.checkOut.value <= F.checkIn.value) return show('error', T.badDates);
    const q = stayQuery();
    history.replaceState(
      null,
      '',
      '?' +
        new URLSearchParams(
          [...S.params.entries()].filter(([k]) => (k === 'api' && S.override) || k === 'source'),
          ...q.entries(),
        ).toString() +
        '#' +
        id,
    );
    price();
  });

  // ---- the quote, signed in, and the booking --------------------------------------------------------------------
  async function askQuote() {
    hide();
    if (S.demo) return show('notice', T.demoQuote);
    const auth = S.token.get();
    if (!auth) {
      const next = location.pathname + location.search + location.hash;
      location.href = '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(next);
      return;
    }
    const body = {
      listingId: id,
      checkIn: F.checkIn.value,
      checkOut: F.checkOut.value,
      guests: Number(F.guests.value || 1),
    };
    if (F.children.value) body.children = Number(F.children.value);
    if (F.sleepers && F.sleepers.value) body.sleepers = Number(F.sleepers.value);
    if (F.code.value.trim()) body.code = F.code.value.trim();
    const made = await command('/quotes', { body, auth });
    if (!made) return;
    const r = await S.call('/quotes/' + encodeURIComponent(made.result.id), { auth });
    if (r.status !== 200) return show('error', T.network);
    quote = r.data;
    quoteBox.hidden = false;
    priceBox.querySelector('#ask-quote').hidden = true;
    const rules = quote.houseRules;
    quoteBox.innerHTML = `<h3>${T.quoteTitle}</h3>${ledger(quote, quote.currency)}
      <p class="muted small">${T.quoteValid.replace('{when}', when(quote.validUntil))} ${T.policy[quote.cancellationPolicy] || ''}${rules ? ' · ' + T.rules.times.replace('{in}', rules.checkInFrom).replace('{out}', rules.checkOutBefore) : ''}</p>
      <p class="muted small" id="countdown"></p>
      ${listing && listing.free ? `<div class="field"><label for="introduction">${T.introduction}</label><textarea id="introduction" maxlength="2000" rows="4" required></textarea><p class="muted small">${T.introductionNote}</p></div>${listing.freeCardRequired ? '<div class="card-check" id="card-check"></div>' : ''}` : ''}
      ${venueAsk(listing)}
      <div class="actions"><button class="pill-btn primary" id="book">${listing && listing.bookingMode === 'request' ? T.request : T.book}</button></div>
      <p class="muted small">${listing && listing.free ? T.freeRequestNote : listing && listing.bookingMode === 'request' ? T.requestNote : T.bookNote}</p>`;
    quoteBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
    tick();
    if (
      listing &&
      ((listing.free && listing.freeCardRequired) || (listing.eventVenue && listing.eventVenue.deposit > 0))
    )
      cardCheck(auth);
    document.getElementById('book').addEventListener('click', e =>
      busy(e.currentTarget, async () => {
        hide();
        const body = { quoteId: quote.id, source };
        const intro = document.getElementById('introduction');
        if (intro) body.introduction = intro.value;
        const event = document.getElementById('event-type');
        if (event) body.eventType = event.value;
        const booked = await command('/bookings', { body, auth });
        if (!booked) return;
        show('ok', T.booked);
        location.href = '../bookings/' + S.keep + '#' + booked.result.id;
      }),
    );
  }
  // An event venue is asked for an event it takes, with a message to its host, and a card verified when it asks a deposit.
  function venueAsk(l) {
    const v = l && l.eventVenue;
    if (!v) return '';
    const options = v.eventTypes
      .map(t => `<option value="${esc(t)}">${esc(eventLabels.get(t) || t)}</option>`)
      .join('');
    return `<div class="field"><label for="event-type">${T.venue.eventType}</label><select id="event-type" required>${options}</select></div>
      <div class="field"><label for="introduction">${T.venue.message}</label><textarea id="introduction" maxlength="2000" rows="4" required></textarea><p class="muted small">${T.venue.messageNote}</p></div>
      ${v.deposit > 0 ? `<p class="muted small">${T.venue.depositNote.replace('{amount}', money(v.deposit, l.currency))}</p><div class="card-check" id="card-check"></div>` : ''}`;
  }
  // A free stay is asked for once the traveller's card is verified at the provider, never charged (the free-hosting storm).
  async function cardCheck(auth) {
    const box = document.getElementById('card-check');
    if (!box) return;
    const r = await S.call('/travellers/me/card-check', { auth });
    if (r.status === 200 && r.data.status === 'verified') {
      box.innerHTML = `<p class="muted small">${T.card.verified}</p>`;
      return;
    }
    box.innerHTML = `<p class="small">${listing && listing.eventVenue ? T.venue.cardWhy : T.card.why}</p>
      <div class="actions"><button type="button" class="pill-btn" id="verify-card">${T.card.verify}</button></div>`;
    document.getElementById('verify-card').addEventListener('click', e =>
      busy(e.currentTarget, async () => {
        hide();
        const returnTo = location.pathname + location.search + location.hash;
        const started = await command('/travellers/me/card-check', { body: { returnTo }, auth });
        if (!started) return;
        if (started.result.status === 'verified') return cardCheck(auth);
        const checkUrl = S.followable(started.result.checkUrl);
        if (!checkUrl) return show('error', T.network);
        location.href = checkUrl;
      }),
    );
  }
  function tick() {
    if (!quote) return;
    const left = Math.max(0, Math.round((new Date(quote.validUntil) - Date.now()) / 1000));
    const el = document.getElementById('countdown');
    if (!el) return;
    el.textContent = left
      ? T.countdown.replace('{m}', Math.floor(left / 60)).replace('{s}', String(left % 60).padStart(2, '0'))
      : T.quoteExpired;
    const book = document.getElementById('book');
    if (book) book.disabled = !left;
    if (left) setTimeout(tick, 1000);
  }
})();
