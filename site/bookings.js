// My bookings: the list (GET /bookings/mine) and one booking with its payment (GET /bookings/{id}), chosen by the
// hash (#<id>), and the arrival of a paid stay (GET /bookings/{id}/arrival-instructions, POST /bookings/{id}/confirm-arrival). Paying asks the provider for a page (POST /bookings/{id}/pay, the operation's result) and goes
// there; a direct transfer reads the host's instructions and sends the proof as bytes. The page decides nothing:
// every status and refusal is the API's, shown in the page's words.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../login/' });
  const listView = document.getElementById('list');
  const oneView = document.getElementById('one');
  const money = (c, cur) => S.money(c, cur, T.locale);
  const day = iso => S.day(iso, T.locale);
  const when = iso => S.when(iso, T.locale);
  const esc = S.esc;
  const nights = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
  const plural = (n, word) => `${n} ${n > 1 ? word : word.replace(/s$/, '')}`;

  if (!S.api) {
    show('notice', T.prelaunch);
    return;
  }
  // The provider sends a donor back here too, with the donation's reference (ADR 139): their donation is on its own page.
  const returned = S.params.get('reference') || '';
  if (/^(monthly-)?donation:/.test(returned)) {
    location.href = '../donate/?returned' + S.keep.replace('?', '&');
    return;
  }
  const auth = S.token.get();
  if (!auth) {
    location.href = '../login/' + S.keep;
    return;
  }
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  // Back from the provider's page after an assistant asked for the payment: the booking is shown, and once it reads paid, the
  // person is sent back to the assistant.
  const goBack = S.returnTo.take(returned);
  if (goBack && !location.hash) history.replaceState(null, '', location.pathname + location.search + '#' + returned);
  const listings = new Map();
  async function listingName(id) {
    if (!listings.has(id)) {
      // As the signed-in traveller: a test listing (ADR 212) answers its own traveller, and only them.
      const r = await S.callKept('/listings/' + encodeURIComponent(id), { auth }).catch(() => ({ status: 0 }));
      listings.set(id, r.status === 200 && r.data ? r.data : null);
    }
    const l = listings.get(id);
    return l ? `${l.title || T.aListing}${l.city ? ', ' + l.city : ''}` : T.aListing;
  }
  const statusPill = (s, cls) => `<span class="pill ${cls || s}">${esc(T.status[s] || s)}</span>`;

  // Offline (ADR 131): the bookings, the listings and the arrival instructions last read on this device are shown, said to be
  // a copy of when; what acts (paying, confirming, writing) waits for the network. A page never read here says so.
  function offlineCopy(view, at) {
    view.classList.toggle('offline-copy', !!at);
    if (at) show('notice', T.offlineCopy.replace('{when}', when(at)));
  }
  async function route() {
    hide();
    const id = location.hash.replace(/^#/, '');
    try {
      if (id) await one(id);
      else await list();
    } catch {
      const view = id ? document.getElementById('one-body') : document.getElementById('list-body');
      view.innerHTML = `<p class="alert error">${navigator.onLine === false ? T.offlineNone : T.network}</p>`;
    }
  }
  window.addEventListener('hashchange', route);
  // The network is back: the page is read again, from the API.
  window.addEventListener('online', route);
  // Back from the provider's page, the browser may show the page from its cache: read the booking again.
  window.addEventListener('pageshow', e => e.persisted && route());
  route().then(() => goBack && backToAssistant(returned, goBack.client));

  // The way back to the assistant that asked for the payment: the booking is read again until its payment is paid (the
  // provider's word reaches Akoste a moment after the person paid), then the page offers the way back and closes itself where the
  // browser lets a page close. A payment still not confirmed only offers the way back.
  async function backToAssistant(id, client) {
    const known = S.assistantOf(client);
    const name = known ? known.name : T.yourAssistant;
    const box = document.createElement('div');
    box.className = 'back-to-assistant';
    box.setAttribute('role', 'status');
    oneView.insertBefore(box, document.getElementById('one-body'));
    // While the provider's word is awaited, the page says so.
    box.innerHTML = `<p class="alert notice waiting"><span class="spinner" aria-hidden="true"></span>${esc(T.checkingPaid)}</p>`;
    const render = paid => {
      box.innerHTML = `<p class="alert ${paid ? 'ok' : 'notice'}">${esc((paid ? T.paidBack : T.notPaidBack).replace('{client}', name))}</p>${
        known
          ? `<div class="actions"><a class="pill-btn primary" id="back-to" data-leaves href="${known.home}">${esc(T.backTo.replace('{client}', known.name))}</a></div>`
          : ''
      }`;
    };
    for (let i = 0; i < 12; i++) {
      const r = await S.call('/bookings/' + encodeURIComponent(id), { auth }).catch(() => ({ status: 0 }));
      if (r.status === 200 && r.data && r.data.payment && r.data.payment.status === 'paid') {
        if (i > 0) await route();
        render(true);
        setTimeout(() => window.close(), 2500);
        return;
      }
      await new Promise(resolve => setTimeout(resolve, i < 4 ? 1000 : 2000));
    }
    render(false);
  }

  // ---- the list ----------------------------------------------------------------------------------------------------
  async function list() {
    oneView.hidden = true;
    listView.hidden = false;
    const body = document.getElementById('list-body');
    body.innerHTML = `<p class="muted">${T.loading}</p>`;
    const r = await S.callKept('/bookings/mine', { auth });
    if (r.status === 401) return (S.token.clear(), (location.href = '../login/' + S.keep));
    if (r.status !== 200) return void (body.innerHTML = `<p class="alert error">${T.network}</p>`);
    offlineCopy(listView, r.offline);
    // Three sections, one under the other: under way and to come (the stay under way, then the settled stays, nearest arrival
    // first); being processed (a request waiting for its host, a confirmed stay still to pay; nearest arrival first); past and
    // closed (ended, lapsed, cancelled, declined, expired, withdrawn; the latest first). Two of the same nights: the one made latest first.
    const today = localDay(0);
    const sectionOf = b => {
      if (stayState(b) === 'ongoing') return 'now';
      if (b.status === 'requested' && b.checkOut > today) return 'pending';
      if (b.status === 'confirmed' && b.checkIn > today)
        return ['', 'paid', 'declared'].includes(payState(b)) ? 'now' : 'pending';
      return 'past';
    };
    const latestMade = (a, b) => (a.madeAt && b.madeAt ? Date.parse(b.madeAt) - Date.parse(a.madeAt) : 0);
    const byStay = (a, b, way) => (a.checkIn === b.checkIn ? 0 : (a.checkIn < b.checkIn ? -1 : 1) * way);
    const underWay = b => (stayState(b) === 'ongoing' ? 0 : 1);
    const sections = { now: [], pending: [], past: [] };
    for (const b of r.data) sections[sectionOf(b)].push(b);
    sections.now.sort((a, b) => underWay(a) - underWay(b) || byStay(a, b, 1) || latestMade(a, b));
    sections.pending.sort((a, b) => byStay(a, b, 1) || latestMade(a, b));
    sections.past.sort((a, b) => byStay(a, b, -1) || latestMade(a, b));
    if (!r.data.length)
      return void (body.innerHTML = `<div class="empty"><p>${T.none}</p><a class="pill-btn primary" href="../">${T.findOne}</a></div>`);
    body.innerHTML = '';
    for (const key of ['now', 'pending', 'past']) {
      if (!sections[key].length) continue;
      const part = document.createElement('section');
      part.className = 'bookings-section';
      part.dataset.section = key;
      part.innerHTML = `<h2>${esc(T.sections[key])}</h2>`;
      body.appendChild(part);
      for (const b of sections[key]) part.appendChild(await row(b));
    }
  }

  /** One booking as a row of the list: its stay, when it was made, its price and its pills. */
  async function row(b) {
    const name = await listingName(b.listingId);
    const paid = payState(b);
    const stay = stayState(b);
    const a = document.createElement('a');
    a.className = 'booking-row';
    a.href = '#' + b.id;
    a.innerHTML = `<div><b>${esc(name)}</b><div class="muted">${day(b.checkIn)} → ${day(b.checkOut)} · ${plural(nights(b.checkIn, b.checkOut), T.nights)} · ${plural(b.guests, T.guests)}</div>${b.madeAt ? `<div class="muted small">${esc(T.madeOn.replace('{when}', when(b.madeAt)))}</div>` : ''}</div>
        <div class="row-right"><b class="tabular">${money(b.total, b.currency)}</b><div>${statusPill(shownStatus(b))}${paid ? ' ' + statusPill(paid, 'pay-' + paid) : ''}${stay ? ' ' + statusPill(stay, 'stay-' + stay) : ''}</div></div>`;
    return a;
  }

  /** The reader's own day, `offset` days from today, written YYYY-MM-DD. */
  function localDay(offset) {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /** Where a confirmed stay is, by the reader's own day: `ongoing` from its check-in day to the day before it leaves, `soon` the day before it begins; '' otherwise. */
  function stayState(b) {
    if (b.status !== 'confirmed') return '';
    const today = localDay(0);
    if (b.checkIn <= today && today < b.checkOut) return 'ongoing';
    if (b.checkIn === localDay(1)) return 'soon';
    return '';
  }

  /**
   * The status a booking reads as: a confirmed stay whose last day has come, and that went well — paid, declared paid by the host,
   * or free — reads `ended`; a confirmed stay left unpaid keeps `confirmed`, beside what it still owes. Every other status is the API's.
   */
  /** Whether the stay is in its review window, as the page reads it: confirmed, from its check-out day up to 14 days after it. The API decides. */
  const reviewable = b => b.status === 'confirmed' && b.checkOut <= localDay(0) && b.checkOut >= localDay(-14);

  function shownStatus(b) {
    if (b.status !== 'confirmed' || b.checkOut > localDay(0)) return b.status;
    const settled = !(b.total > 0) || ['paid', 'declared'].includes(payState(b));
    return settled ? 'ended' : b.status;
  }

  /** Where a confirmed booking's payment is, as the list reads it: paid, declared paid by the host, or still to pay; '' otherwise. */
  function payState(b) {
    if (b.status !== 'confirmed' || !(b.total > 0)) return '';
    if (b.paidAt) return b.paidBy === 'direct' ? 'declared' : 'paid';
    return b.payment ? b.payment.status : 'due';
  }

  // ---- one booking, and its payment ------------------------------------------------------------------------------
  async function one(id) {
    listView.hidden = true;
    oneView.hidden = false;
    const box = document.getElementById('one-body');
    box.innerHTML = `<p class="muted">${T.loading}</p>`;
    const r = await S.callKept('/bookings/' + encodeURIComponent(id), { auth });
    if (r.status === 401) return (S.token.clear(), (location.href = '../login/' + S.keep));
    if (r.status === 404) return void (box.innerHTML = `<p class="alert error">${T.notFound}</p>`);
    if (r.status !== 200) return void (box.innerHTML = `<p class="alert error">${T.network}</p>`);
    offlineCopy(oneView, r.offline);
    const b = r.data;
    const name = await listingName(b.listingId);
    const p = b.payment;
    const lines = (b.lines || [])
      .map(
        l =>
          `<tr class="${l.for === 'platform' ? 'zero' : ''}"><td>${esc(S.lineLabel(l.label, T.locale))}${l.for === 'external' ? ` <span class="muted small">${T.external}</span>` : ''}</td><td>${money(l.amount, b.currency)}</td></tr>`,
      )
      .join('');
    let payBlock = '';
    if (b.status === 'requested')
      payBlock = `<p>${T.requested}${b.expiresAt ? ' ' + T.until.replace('{when}', when(b.expiresAt)) : ''}</p>`;
    else if (b.status === 'declined' || b.status === 'expired' || b.status === 'withdrawn')
      payBlock = `<p>${T.closed[b.status]}</p>`;
    else if (b.status === 'lapsed') payBlock = `<p>${T.closed.lapsed}</p>`;
    else if (b.status === 'cancelled') {
      const c = b.cancellation;
      payBlock = `<p>${T.cancelledBy[c ? c.by : 'traveller']} ${c ? when(c.at) : ''}.</p>`;
      if (b.refund)
        payBlock += `<p>${T.refund[b.refund.status].replace('{amount}', money(b.refund.amount, b.currency))}</p>`;
    } else if (b.total === 0 && b.status === 'confirmed') {
      // A free stay owes nothing: nobody pays it, and its arrival is given as a paid stay's is (the free-hosting storm).
      payBlock = `<p>${T.nothingToPay}</p>`;
    } else if (p) {
      const due = p.dueBy ? `<p class="muted">${T.dueBy.replace('{when}', when(p.dueBy))}</p>` : '';
      if (p.status === 'due')
        payBlock = `${due}<div class="actions"><button class="pill-btn primary" id="pay">${T.payOnline}</button><button class="pill-btn" id="refresh">${T.iPaid}</button></div><div id="transfer"></div>`;
      else if (p.status === 'requires_action')
        payBlock = `${due}<p>${T.requiresAction}</p><div class="actions"><a class="pill-btn primary" href="${esc(S.followable(p.actionUrl) || '#')}">${T.resume}</a><button class="pill-btn" id="refresh">${T.iPaid}</button></div>`;
      else if (p.status === 'pending')
        payBlock = `${due}<p>${T.pending}</p><div class="actions"><button class="pill-btn" id="refresh">${T.refresh}</button></div>`;
      else if (p.status === 'paid')
        payBlock = `<p>${T.paid}${p.fee ? ' ' + T.fee.replace('{fee}', money(p.fee, b.currency)) : ''}</p>${p.refunded ? `<p>${T.refunded.replace('{amount}', money(p.refunded, b.currency))}</p>` : ''}${p.disputed ? `<p class="alert notice">${T.disputed}</p>` : ''}`;
      else if (p.status === 'declared') payBlock = `<p>${T.declared}</p>`;
      if (p.transfer)
        payBlock += `<p class="muted">${T.transfer[p.transfer.status]} (${esc(p.transfer.proof.name)}, ${when(p.transfer.at)})</p>`;
    }
    box.innerHTML = `
      <div class="one-head">
        <div><h2>${esc(name)}</h2><p class="muted">${day(b.checkIn)} → ${day(b.checkOut)} · ${plural(nights(b.checkIn, b.checkOut), T.nights)} · ${plural(b.guests, T.guests)}${b.children ? ` (${b.children} ${T.children})` : ''}</p></div>
        <div>${statusPill(shownStatus(b))}${p && b.status === 'confirmed' ? ' ' + statusPill(p.status, 'pay-' + p.status) : ''}</div>
      </div>
      <div class="actions">${reviewable(b) ? `<a class="pill-btn primary" href="../review/${S.keep}#${encodeURIComponent(b.id)}" data-review>${esc(T.reviewStay)}</a>` : ''}<a class="pill-btn" href="../listing/${S.keep}#${encodeURIComponent(b.listingId)}">${esc(T.seeListing)}</a><a class="pill-btn" href="../listing-history/${S.keep}#${encodeURIComponent(b.listingId)}" data-history>${esc(T.listingHistory)}</a><a class="pill-btn" href="../messages/?listing=${encodeURIComponent(b.listingId)}&booking=${encodeURIComponent(b.id)}${S.keep ? '&' + S.keep.slice(1) : ''}">${esc(T.writeHost)}</a></div>
      <section class="auth-card"><h3>${T.total}</h3><table class="ledger-table tabular"><tbody>${lines}<tr class="total"><td>${T.totalLine}</td><td>${money(b.total, b.currency)}</td></tr></tbody></table>
        <p class="muted small">${esc((T.policies && T.policies[b.cancellationPolicy]) || `${T.policy}: ${b.cancellationPolicy}`)}</p></section>
      ${b.introduction ? `<section class="auth-card"><h3>${T.introduction}</h3><p>${esc(b.introduction)}</p></section>` : ''}
      ${
        b.event
          ? `<section class="auth-card"><h3>${T.event.title}</h3><p>${esc(
              T.event.line
                .replace('{type}', T.event.types[b.event.type] || b.event.type)
                .replace('{n}', b.event.attendees)
                .replace('{sleepers}', b.event.sleepers),
            )}</p></section>`
          : ''
      }
      <section class="auth-card" id="deposit" hidden></section>
      <section class="auth-card" id="pay-card"><h3>${T.paymentTitle}</h3>${payBlock}</section>
      <section class="auth-card" id="arrival" hidden></section>
      <section class="auth-card" id="receipts" hidden><h3>${T.receipts}</h3><ul id="receipts-list"></ul></section>
      <section class="auth-card" id="invoice" hidden></section>
      <section class="auth-card trust" id="trust"></section>`;
    protections(b);
    if (b.status === 'confirmed' && ((p && (p.status === 'paid' || p.status === 'declared')) || b.total === 0))
      arrival(id).catch(() => null);
    if (r.offline) return;
    document.getElementById('refresh')?.addEventListener('click', () => one(id));
    document.getElementById('pay')?.addEventListener('click', e =>
      busy(e.currentTarget, async () => {
        hide();
        const made = await command('/bookings/' + encodeURIComponent(id) + '/pay', { body: {}, auth });
        if (!made) return;
        const offer = made.result || {};
        const url = S.followable(offer.actionUrl || offer.payUrl);
        if (url) {
          show('ok', T.goingToPay);
          location.href = url;
        } else show('notice', T.noPayPage);
      }),
    );
    if (p && p.status === 'due' && !p.transfer) transferBlock(id).catch(() => null);
    receipts(id, b.currency).catch(() => null);
    if (b.event && b.event.deposit > 0 && b.status === 'confirmed') deposit(id).catch(() => null);
    // A paid stay has an invoice, the host's, asked for here and read on its own printable page (ADR 149); a free one has none.
    if (p && (p.status === 'paid' || p.status === 'declared') && b.total > 0) invoice(id).catch(() => null);
  }

  // ---- an event venue's deposit: where it is, and, when the card refused it, another card and the hold asked again ----
  async function deposit(id) {
    const box = document.getElementById('deposit');
    const D = T.deposit;
    const r = await S.call('/bookings/' + encodeURIComponent(id) + '/deposit', { auth });
    if (r.status !== 200 || !r.data) return;
    const d = r.data;
    const said = (D.status[d.status] || d.status)
      .replace('{amount}', money(d.amount, d.currency))
      .replace('{holdOn}', day(d.holdOn))
      .replace('{releaseOn}', day(d.releaseOn))
      .replace('{captured}', money(d.captured || 0, d.currency));
    box.hidden = false;
    box.innerHTML = `<h3>${D.title}</h3><p>${esc(said)}</p>${d.failure ? `<p class="muted small">${esc(D.reason.replace('{reason}', d.failure))}</p>` : ''}
      ${d.status === 'hold-failed' ? `<p class="small">${D.retryNote}</p><div class="actions"><button class="pill-btn" type="button" id="another-card">${D.anotherCard}</button><button class="pill-btn primary" type="button" id="retry-hold">${D.retry}</button></div>` : ''}`;
    document.getElementById('another-card')?.addEventListener('click', e =>
      busy(e.currentTarget, async () => {
        hide();
        const returnTo = location.pathname + location.search + location.hash;
        const started = await command('/travellers/me/card-check', { body: { returnTo, another: true }, auth });
        if (!started) return;
        const checkUrl = S.followable(started.result.checkUrl);
        if (checkUrl) location.href = checkUrl;
        else show('error', T.network);
      }),
    );
    document.getElementById('retry-hold')?.addEventListener('click', e =>
      busy(e.currentTarget, async () => {
        hide();
        const made = await command('/bookings/' + encodeURIComponent(id) + '/deposit/hold', { body: {}, auth });
        if (!made) return;
        show(made.result.status === 'held' ? 'ok' : 'error', made.result.status === 'held' ? D.held : D.failedAgain);
        deposit(id);
      }),
    );
  }

  // ---- the traveller's protections on this booking, and the claim once the stay took place ----------------------
  function protections(b) {
    const box = document.getElementById('trust');
    const today = new Date().toISOString().slice(0, 10);
    const p = b.payment;
    // A claim is opened from the arrival day on, up to 14 days after the check-out (ADR 118).
    const begun = b.status === 'confirmed' && b.checkIn <= today;
    const windowEnd = new Date(new Date(b.checkOut).getTime() + 14 * 86400000).toISOString().slice(0, 10);
    const inWindow = begun && today <= windowEnd;
    const afterStay = begun && today > windowEnd;
    const items = [
      { ok: true, text: T.trust.held },
      {
        ok: !p || p.status !== 'declared',
        text: p && p.status === 'declared' ? T.trust.declared : T.trust.providerOnly,
      },
      { ok: true, text: T.trust.hidden },
      {
        ok: true,
        text: inWindow
          ? T.trust.claimOpen.replace('{until}', day(windowEnd))
          : afterStay
            ? T.trust.claimClosed.replace('{until}', day(windowEnd))
            : T.trust.claimLater.replace('{until}', day(windowEnd)),
      },
    ];
    box.innerHTML = `<h3>${T.trust.title}</h3>
      <ul class="trust-list">${items.map(i => `<li class="${i.ok ? 'ok' : 'no'}">${i.text}</li>`).join('')}</ul>
      <p class="alert notice trust-rule">${T.trust.never}</p>
      <p class="muted small"><a href="../listing/${S.keep}#${encodeURIComponent(b.listingId)}">${T.trust.reportListing}</a></p>
      ${
        inWindow
          ? `<details class="report"><summary>${T.trust.claim}</summary>
        <form id="claim" class="report-form">
          <div class="field"><label for="claim-amount">${T.trust.claimAmount}</label><input id="claim-amount" name="amount" type="number" min="0" step="0.01" required /></div>
          <div class="field"><label for="claim-text">${T.trust.claimText}</label><textarea id="claim-text" name="description" rows="4" required></textarea></div>
          <button class="pill-btn" type="submit">${T.trust.claimSend}</button>
        </form></details>`
          : ''
      }`;
    document.getElementById('claim')?.addEventListener('submit', e => {
      e.preventDefault();
      busy(e.target.querySelector('button'), async () => {
        hide();
        const amount = Math.round(Number(e.target.elements.amount.value) * 100);
        const made = await command('/bookings/' + encodeURIComponent(b.id) + '/claims', {
          body: { amount, description: e.target.elements.description.value.trim() },
          auth,
        });
        if (!made) return;
        show('ok', T.trust.claimSent);
        e.target.closest('details').open = false;
      });
    });
  }

  // The arrival of a paid stay (ADR 118): when the traveller may arrive, the host's instructions from the day before, and the
  // confirmation that pays the host. Before the day before, the API refuses ArrivalInstructionsNotYet (403), told as such.
  async function arrival(id) {
    const box = document.getElementById('arrival');
    const r = await S.callKept('/bookings/' + encodeURIComponent(id) + '/arrival-instructions', { auth });
    if (r.status === 403) {
      box.innerHTML = `<h3>${T.arrival.title}</h3><p class="muted">${T.arrival.notYet}</p>`;
      box.hidden = false;
      return;
    }
    if (r.status !== 200 || !r.data) return;
    const a = r.data;
    const local = new Intl.DateTimeFormat(T.locale, {
      timeZone: a.timeZone,
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(a.arrivesAt));
    const settled = a.arrival
      ? `<p class="alert ok">${T.arrival[a.arrival.how].replace('{when}', when(a.arrival.at))}</p>`
      : '';
    const confirm = a.confirmable
      ? `<p class="muted small confirm-hint">${T.arrival.confirmHint}</p><div class="actions"><button class="pill-btn primary" id="confirm-arrival">${T.arrival.confirm}</button></div>`
      : '';
    box.innerHTML = `<h3>${T.arrival.title}</h3>
      <p>${T.arrival.from.replace('{when}', esc(local)).replace('{zone}', esc(a.timeZone))}</p>
      ${
        a.instructions
          ? `<h4>${T.arrival.instructions}</h4><p class="instructions" style="white-space: pre-line">${esc(a.instructions)}</p>`
          : `<p class="muted">${T.arrival.none}</p>`
      }
      ${settled}${confirm}`;
    box.hidden = false;
    document.getElementById('confirm-arrival')?.addEventListener('click', e =>
      busy(e.currentTarget, async () => {
        hide();
        const made = await command('/bookings/' + encodeURIComponent(id) + '/confirm-arrival', { body: {}, auth });
        if (!made) return;
        show('ok', T.arrival.done);
        arrival(id);
      }),
    );
  }

  // The direct transfer: the host's instructions, and the proof as bytes.
  async function transferBlock(id) {
    const slot = document.getElementById('transfer');
    if (!slot) return;
    const r = await S.call('/bookings/' + encodeURIComponent(id) + '/payment-instructions', { auth });
    // Not offered on this listing (ADR 107): said in one line, without why; the payment goes through the provider.
    if (r.status === 403 && r.data && r.data.error === 'DirectTransferNotOffered')
      return void (slot.innerHTML = `<p class="muted small transfer-note">${T.transferNotOffered}</p>`);
    if (r.status !== 200 || !r.data) return;
    const i = r.data;
    slot.innerHTML = `<details class="transfer"><summary>${T.transferTitle}</summary>
      <p class="muted">${T.transferText}</p>
      <dl class="kv"><dt>IBAN</dt><dd class="tabular">${esc(i.iban)}</dd><dt>${T.holder}</dt><dd>${esc(i.holder)}</dd><dt>${T.reference}</dt><dd class="tabular">${esc(i.reference)}</dd></dl>
      ${i.changedRecently ? `<p class="alert notice">${T.changedRecently}</p>` : ''}
      <form id="proof" class="inline"><div class="field"><label for="proof-file">${T.proofLabel}</label><input id="proof-file" type="file" accept="application/pdf,image/jpeg,image/png" required /><span class="hint">${T.proofHint}</span></div><button class="pill-btn" type="submit">${T.sendProof}</button></form></details>`;
    document.getElementById('proof').addEventListener('submit', e => {
      e.preventDefault();
      const file = document.getElementById('proof-file').files[0];
      if (!file) return;
      busy(e.target.querySelector('button'), async () => {
        hide();
        if (file.size > 5242880) return show('error', T.errors.InvalidTransferProofSize);
        const bytes = await file.arrayBuffer();
        const made = await command(
          '/bookings/' + encodeURIComponent(id) + '/transfer-proof?name=' + encodeURIComponent(file.name),
          { raw: bytes, auth },
        );
        if (!made) return;
        show('ok', T.proofSent);
        one(id);
      });
    });
  }

  async function receipts(id, currency) {
    const r = await S.call('/receipts/mine', { auth });
    if (r.status !== 200 || !Array.isArray(r.data)) return;
    const mine = r.data.filter(x => x.bookingId === id);
    if (!mine.length) return;
    const ul = document.getElementById('receipts-list');
    ul.innerHTML = mine
      .map(
        x =>
          `<li><span class="tabular">N° ${x.number}</span> · ${T.receiptKind[x.kind] || x.kind} · <b class="tabular">${money(x.amount, x.currency || currency)}</b> · ${when(x.at)}</li>`,
      )
      .join('');
    document.getElementById('receipts').hidden = false;
  }

  // ---- the invoice of a paid stay (ADR 149) ---------------------------------------------------------------------
  // Asked for once, addressed to whom the traveller says; corrected later: in place while it waits for the host, by a credit
  // note and a new invoice once issued.
  async function invoice(id) {
    const box = document.getElementById('invoice');
    const I = T.invoice;
    const r = await S.call('/bookings/' + encodeURIComponent(id) + '/invoice', { auth });
    const page = `../invoice/?booking=${encodeURIComponent(id)}${S.keep ? '&' + S.keep.slice(1) : ''}`;
    if (r.status === 200 && r.data) {
      const inv = r.data;
      // The refunds credited against the invoice that stands, not the notes that cancelled the ones it replaced.
      const notes = (inv.creditNotes || []).filter(
        n => n.status === 'issued' && n.creditedNumber === inv.number,
      ).length;
      const said =
        inv.status === 'issued'
          ? `<p>${esc(I.issued.replace('{number}', inv.number))}${notes ? ' ' + esc(I.notes.replace('{n}', notes)) : ''}</p>
             <div class="actions"><a class="pill-btn primary" href="${page}">${I.see}</a></div>`
          : `<p>${I.awaiting}</p>`;
      box.innerHTML = `<h3>${I.title}</h3>${said}
        <details class="invoice-correct"><summary>${I.correct}</summary>
          <p class="muted small">${inv.status === 'issued' ? esc(I.correctIssued.replace('{number}', inv.number)) : I.correctAwaiting}</p>
          ${addresseeForm('correction', inv.billedTo, I.correctAsk)}
        </details>`;
      box.hidden = false;
      onAddressee(box.querySelector('#correction-form'), '/invoice/correction', made =>
        made.result && made.result.status === 'issued'
          ? I.doneCorrected.replace('{number}', made.result.number)
          : I.doneReaddressed,
      );
      return;
    }
    if (r.status !== 404) return;
    box.innerHTML = `<h3>${I.title}</h3><p class="muted">${I.intro}</p>${addresseeForm('invoice', null, I.ask, I.final)}`;
    box.hidden = false;
    onAddressee(box.querySelector('#invoice-form'), '/invoice', made =>
      made.result && made.result.status === 'issued' ? I.doneIssued : I.doneAwaiting,
    );

    // The form for whom an invoice is addressed to, its fields named by `prefix`, filled with `to` when there is one.
    function addresseeForm(prefix, to, submit, final) {
      const company = to && to.kind === 'company';
      const value = v => (v ? esc(v) : '');
      return `<form id="${prefix}-form" class="invoice-form">
        <fieldset class="field"><legend>${I.to}</legend>
          <label><input type="radio" name="kind" value="person" ${company ? '' : 'checked'} /> ${I.person}</label>
          <label><input type="radio" name="kind" value="company" ${company ? 'checked' : ''} /> ${I.company}</label>
        </fieldset>
        <div class="field"><label for="${prefix}-name">${I.name}</label><input id="${prefix}-name" type="text" name="name" required maxlength="120" autocomplete="name" value="${value(to && to.name)}" /></div>
        <div class="field"><label for="${prefix}-address">${I.address}</label><textarea id="${prefix}-address" name="address" required maxlength="400" rows="3" autocomplete="street-address">${value(to && to.address)}</textarea></div>
        <div class="field"><label for="${prefix}-vat">${I.vat}</label><input id="${prefix}-vat" type="text" name="vatNumber" maxlength="40" value="${value(to && to.vatNumber)}" /><span class="hint">${I.vatHint}</span></div>
        ${final ? `<p class="muted small">${final}</p>` : ''}
        <button class="pill-btn primary" type="submit">${submit}</button>
      </form>`;
    }

    function onAddressee(form, path, done) {
      form.addEventListener('submit', e => {
        e.preventDefault();
        busy(form.querySelector('button[type=submit]'), async () => {
          hide();
          const billedTo = { kind: form.kind.value, name: form.name.value, address: form.address.value };
          if (form.vatNumber.value.trim()) billedTo.vatNumber = form.vatNumber.value.trim();
          const made = await command('/bookings/' + encodeURIComponent(id) + path, { body: { billedTo }, auth });
          if (!made) return;
          show('ok', done(made));
          invoice(id);
        });
      });
    }
  }
})();
