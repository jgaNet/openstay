// An approval's page (ADR 100): an assistant acting for the person asked to run an operation that engages them (a booking,
// a publication, a payment, a cancellation...), and the person grants it here, signed in, on OpenStay's own page — never in
// the assistant. The page reads the approval among the account's (GET /accounts/me/approvals), shows what it is about (the
// quote, the listing or the booking it names, read as the person reads them), and grants it
// (POST /accounts/me/approvals/{id}/grant). The assistant then runs the operation with the approval; a thing that changed
// since is refused there, and asks for a new approval.
(() => {
  const T = window.OPENSTAY_UI;
  const S = window.OpenStay;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../login/' });
  const esc = S.esc;
  const money = (c, cur) => S.money(c, cur, T.locale);
  const day = iso => S.day(iso, T.locale);
  const when = iso => S.when(iso, T.locale);
  const box = document.getElementById('approval');
  const id = decodeURIComponent(location.hash.replace(/^#/, ''));
  const here = () => location.pathname + location.search + location.hash;

  if (!S.api) return show('notice', T.prelaunch);
  if (!id) return show('error', T.noId);
  const auth = S.token.get();
  if (!auth)
    return void (location.href = '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(here()));
  document.getElementById('signout').addEventListener('click', () => {
    S.token.clear();
    location.href = '../' + S.keep;
  });
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  load();

  async function load() {
    box.innerHTML = `<p class="muted">${T.loading}</p>`;
    const r = await S.call('/accounts/me/approvals', { auth });
    if (r.status === 401) {
      S.token.clear();
      return void (location.href = '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(here()));
    }
    if (r.status !== 200 || !Array.isArray(r.data))
      return void (box.innerHTML = `<p class="alert error">${T.network}</p>`);
    const a = r.data.find(x => x.id === id);
    if (!a) return void (box.innerHTML = `<p class="alert error">${T.notYours}</p>`);
    const expired = a.status === 'expired' || (a.status === 'requested' && new Date(a.expiresAt) < new Date());
    const what = T.operations[a.operation] || a.operation;
    const who = a.client ? T.askedBy.replace('{client}', esc(a.client.name || T.anAssistant)) : T.askedByYou;
    box.innerHTML = `<p class="kicker">${T.kicker}</p>
      <h1>${esc(what)}</h1>
      <p class="muted">${who} · ${T.askedAt.replace('{when}', when(a.requestedAt))}</p>
      <section class="auth-card" id="intention"><p class="muted">${T.loading}</p></section>
      ${T.effects[a.operation] ? `<p class="alert ${T.final.includes(a.operation) ? 'error' : 'notice'} effect">${T.effects[a.operation]}</p>` : ''}
      <div id="decision"></div>`;
    intention(a);
    const decision = document.getElementById('decision');
    if (a.status === 'used') return void (decision.innerHTML = `<p class="alert ok">${T.used}</p>`);
    if (a.status === 'granted')
      return void (decision.innerHTML = `<p class="alert ok">${T.granted}</p><p class="muted">${T.backToAssistant}</p>`);
    if (expired) return void (decision.innerHTML = `<p class="alert error">${T.expired}</p>`);
    decision.innerHTML = `<p class="muted">${T.validUntil.replace('{when}', when(a.expiresAt))}</p>
      <p>${T.explain}</p>
      <div class="actions"><button class="pill-btn primary" id="grant" type="button">${T.grant}</button></div>
      <p class="muted small">${T.notGranting}</p>`;
    document.getElementById('grant').addEventListener('click', e =>
      busy(e.currentTarget, async () => {
        hide();
        const done = await command('/accounts/me/approvals/' + encodeURIComponent(a.id) + '/grant', {
          body: undefined,
          auth,
        });
        if (!done) return;
        decision.innerHTML = `<p class="alert ok">${T.granted}</p><p class="muted">${T.backToAssistant}</p>`;
      }),
    );
  }

  // What the approval is about, read as the person reads it: the quote of a booking, the listing of a publication or a
  // decision about a listing, the booking of a payment, a cancellation, a change, a refund. Anything else is named only.
  async function intention(a) {
    const el = document.getElementById('intention');
    const kind = T.kinds[a.operation];
    const id = encodeURIComponent(a.intentionId);
    const ledger = (lines, total, cur) =>
      `<table class="ledger-table tabular"><tbody>${(lines || []).map(l => `<tr class="${l.for === 'platform' ? 'zero' : ''}"><td>${esc(l.label)}</td><td>${money(l.amount, cur)}</td></tr>`).join('')}<tr class="total"><td>${T.total}</td><td>${money(total, cur)}</td></tr></tbody></table>`;
    const titleOf = async listingId => {
      const l = await S.call('/listings/' + encodeURIComponent(listingId), { auth });
      return l.status === 200 ? l.data : null;
    };
    try {
      if (kind === 'quote') {
        const q = await S.call('/quotes/' + id, { auth });
        if (q.status !== 200) throw new Error();
        const l = await titleOf(q.data.listingId);
        el.innerHTML = `<h2>${esc(l ? l.title : T.aStay)}</h2>
          <p class="muted">${l ? esc(l.city) + ' · ' : ''}${day(q.data.checkIn)} → ${day(q.data.checkOut)} · ${T.guests.replace('{n}', q.data.guests)}</p>
          ${ledger(q.data.lines, q.data.total, q.data.currency)}
          <p class="muted small">${esc(T.policy[q.data.cancellationPolicy] || q.data.cancellationPolicy || '')}</p>`;
        return;
      }
      if (kind === 'listing') {
        const l = await titleOf(a.intentionId);
        if (!l) throw new Error();
        el.innerHTML = `<h2>${esc(l.title)}</h2><p class="muted">${esc(l.city)} · ${T.perNight.replace('{price}', money(l.nightlyPrice, l.currency))}</p>
          <p><a href="../listing/${S.keep}#${id}" target="_blank" rel="noopener">${a.operation === 'PublishListing' ? T.seeAsTravellers : T.seeListing}</a></p>`;
        return;
      }
      if (kind === 'booking') {
        const b = await S.call('/bookings/' + id, { auth });
        if (b.status !== 200) throw new Error();
        const l = await titleOf(b.data.listingId);
        el.innerHTML = `<h2>${esc(l ? l.title : T.aStay)}</h2>
          <p class="muted">${b.data.checkIn ? day(b.data.checkIn) + ' → ' + day(b.data.checkOut) : ''}</p>
          ${b.data.lines ? ledger(b.data.lines, b.data.total, b.data.currency) : ''}
          <p><a href="../bookings/${S.keep}#${id}" target="_blank" rel="noopener">${T.seeBooking}</a></p>`;
        return;
      }
      if (kind === 'proposal') {
        const r = await S.call('/hosts/me/bank-details/proposals/' + id, { auth });
        if (r.status !== 200) throw new Error();
        const d = r.data;
        const iban = v =>
          esc(
            String(v)
              .replace(/(.{4})/g, '$1 ')
              .trim(),
          );
        el.innerHTML = `<h2>${T.newDetails}</h2>
          <p><b>${esc(d.holder)}</b><br><span class="tabular">${iban(d.iban)}</span></p>
          ${d.current ? `<p class="muted small">${T.replacing.replace('{holder}', esc(d.current.holder)).replace('{iban}', iban(d.current.iban))}</p>` : `<p class="muted small">${T.firstDetails}</p>`}`;
        return;
      }
      if (kind === 'report') {
        const r = await S.call('/admin/reports/' + id, { auth });
        if (r.status !== 200) throw new Error();
        const x = r.data;
        el.innerHTML = `<h2>${esc(T.reportKinds[x.kind] || x.kind)}</h2>
          <p>${T.reason} <b>${esc(T.reasons[x.reason] || x.reason)}</b></p>
          ${x.details ? `<blockquote class="muted">${esc(x.details)}</blockquote>` : ''}
          ${x.kind === 'listing' ? `<p><a href="../listing/${S.keep}#${encodeURIComponent(x.subjectId)}" target="_blank" rel="noopener">${T.seeListing}</a></p>` : ''}`;
        return;
      }
      if (kind === 'moderation') {
        const r = await S.call('/admin/listings/' + id, { auth });
        if (r.status !== 200) throw new Error();
        const x = r.data;
        el.innerHTML = `<h2>${esc(x.title)}</h2>
          <p class="muted">${esc(T.listingStatus[x.status] || x.status)}</p>
          ${x.documentsPage && a.operation !== 'ReinstateListing' ? `<p><a href="${esc(x.documentsPage)}" target="_blank" rel="noopener">${T.documents}</a></p>` : ''}
          <p><a href="../listing/${S.keep}#${id}" target="_blank" rel="noopener">${T.seeListing}</a></p>`;
        return;
      }
      throw new Error();
    } catch {
      el.innerHTML = `<p class="muted">${T.about.replace('{id}', esc(a.intentionId))}</p>`;
    }
  }
})();
