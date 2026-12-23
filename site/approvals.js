// An approval's page (ADR 100): an assistant acting for the person asked to run an operation that engages them (a booking,
// a publication, a payment, a cancellation...), and the person grants it here, signed in, on Akoste's own page — never in
// the assistant. The page reads the approval among the account's (GET /accounts/me/approvals), shows what it is about (the
// quote, the listing or the booking it names, read as the person reads them), and grants it
// (POST /accounts/me/approvals/{id}/grant), which runs the operation at once (ADR 119): the page follows it to its outcome,
// offers to try again after a rule refused it, and lets the person say no instead (POST .../refuse).
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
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
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  load();

  // The approval as its account reads it, among its own.
  async function read() {
    const r = await S.call('/accounts/me/approvals', { auth });
    if (r.status === 401) {
      S.token.clear();
      location.href = '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(here());
      return null;
    }
    if (r.status !== 200 || !Array.isArray(r.data)) return { network: true };
    return r.data.find(x => x.id === id) || { missing: true };
  }
  // Statuses as the API answers them (ADR 119), and the earlier words of ADR 100 read the same way.
  const statusOf = a => ({ requested: 'pending', used: 'executed' })[a.status] || a.status;

  const assistantOf = a => (a.client ? S.assistantOf(a.client.name) : null);

  // Once the person has decided here and the outcome is settled, the conversation goes on in the assistant: the page says so,
  // offers the way back to it, and closes itself where the browser lets a page close (a tab the assistant opened).
  function backToAssistant(a) {
    if (!a.client) return '';
    const known = assistantOf(a);
    setTimeout(() => {
      window.close();
      // A browser that keeps the page open: nothing more is awaited here, the wheel stops.
      setTimeout(() => document.querySelectorAll('.back-to-assistant > .spinner').forEach(el => el.remove()), 500);
    }, 2500);
    return known
      ? `<p class="muted back-to-assistant" role="status"><span class="spinner" aria-hidden="true"></span>${esc(T.closing.replace('{client}', known.name))}</p>
        <div class="actions"><a class="pill-btn primary" id="back" data-leaves href="${known.home}">${esc(T.backTo.replace('{client}', known.name))}</a></div>`
      : `<p class="muted back-to-assistant" role="status"><span class="spinner" aria-hidden="true"></span>${T.closingAny}</p>`;
  }

  async function load() {
    box.innerHTML = `<p class="muted">${T.loading}</p>`;
    const a = await read();
    if (!a) return;
    if (a.network) return void (box.innerHTML = `<p class="alert error">${T.network}</p>`);
    if (a.missing) return void (box.innerHTML = `<p class="alert error">${T.notYours}</p>`);
    const what = T.operations[a.operation] || a.operation;
    const who = a.client ? T.askedBy.replace('{client}', esc(a.client.name || T.anAssistant)) : T.askedByYou;
    box.innerHTML = `<p class="kicker">${T.kicker}</p>
      <h1>${esc(what)}</h1>
      <p class="muted">${who} · ${T.askedAt.replace('{when}', when(a.requestedAt))}</p>
      <section class="auth-card" id="intention"><p class="muted">${T.loading}</p></section>
      ${argumentsOf(a)}
      ${T.effects[a.operation] ? `<p class="alert ${T.final.includes(a.operation) ? 'error' : 'notice'} effect">${T.effects[a.operation]}</p>` : ''}
      <div id="decision"></div>`;
    intention(a);
    decide(a);
  }

  // The arguments the operation will run with, as the approval carries them (ADR 119).
  function argumentsOf(a) {
    const args = a.arguments && typeof a.arguments === 'object' ? Object.entries(a.arguments) : [];
    if (!args.length) return '';
    const value = (k, v) =>
      /^beneficiar(y|ies)$/.test(k) && T.beneficiaryKinds
        ? (Array.isArray(v) ? v : [v]).map(beneficiary).join(', ')
        : /amount|price|fee/i.test(k) && typeof v === 'number'
          ? money(v, (a.arguments && a.arguments.currency) || 'EUR')
          : /^check(In|Out)$|date$|^until$/i.test(k) && typeof v === 'string' && /^\d{4}-\d\d-\d\d/.test(v)
            ? day(v.slice(0, 10))
            : esc(typeof v === 'object' ? JSON.stringify(v) : String(v));
    return `<dl class="approval-args">${args
      .filter(([k]) => k !== 'currency')
      .map(([k, v]) => `<dt>${esc(T.argNames[k] || k)}</dt><dd>${value(k, v)}</dd>`)
      .join('')}</dl>`;
  }

  // A feature's beneficiary (the feature-reservations storm), as a decision carries it: { kind, id }, or written `kind:id`.
  function beneficiary(b) {
    const [kind, id] =
      b && typeof b === 'object' ? [b.kind, b.id] : String(b).includes(':') ? String(b).split(/:(.*)/) : ['', b];
    const words = T.beneficiaryKinds[kind];
    return esc(words ? words.replace('{id}', id) : String(id));
  }

  // Where the approval stands, and what the person may do: approve or say no; follow the operation once approved; see its
  // outcome; try again after a rule refused it.
  function decide(a, justDecided = false) {
    const decision = document.getElementById('decision');
    const status = statusOf(a);
    const back = () => (justDecided ? backToAssistant(a) : '');
    const expired = status === 'expired' || (status === 'pending' && new Date(a.expiresAt) < new Date());
    if (expired) return void (decision.innerHTML = `<p class="alert error">${T.expired}</p>`);
    if (status === 'refused')
      return void (decision.innerHTML = `<p class="alert notice">${T.refusedDone}</p>` + back());
    if (status === 'executed') {
      // A payment goes on at the provider's page (done() sends the person there): they come back to the assistant after paying.
      const r = a.result || {};
      const paying = a.operation === 'PayBooking' && (r.actionUrl || r.payUrl);
      return void (decision.innerHTML = done(a, paying ? '' : back()));
    }
    if (status === 'granted') {
      decision.innerHTML = S.waiting(T.running);
      return void follow(decision);
    }
    if (status === 'failed') {
      const name = a.error && a.error.name;
      const reason = `<p class="alert error">${T.failed} ${esc(name ? T.errors[name] || name : '')}</p>`;
      // What was approved changed, or the request lacks what the operation needs: only a new request can help.
      if (T.final_refusals.includes(name))
        return void (decision.innerHTML = reason + `<p class="muted">${T.askAgain}</p>` + back());
      decision.innerHTML = `${reason}
        <p class="muted">${T.failedHow}</p>
        <div class="actions"><button class="pill-btn primary" id="retry" type="button">${T.retry}</button></div>`;
      document.getElementById('retry').addEventListener('click', e =>
        busy(e.currentTarget, async () => {
          hide();
          const sent = await command('/accounts/me/approvals/' + encodeURIComponent(a.id) + '/retry', {
            body: undefined,
            auth,
          });
          if (!sent) return;
          decision.innerHTML = S.waiting(T.running);
          follow(decision);
        }),
      );
      return;
    }
    decision.innerHTML = `<p class="muted">${T.validUntil.replace('{when}', when(a.expiresAt))}</p>
      <p>${T.explain}</p>
      <div class="actions"><button class="pill-btn primary" id="grant" type="button">${T.grant}</button><button class="pill-btn" id="refuse" type="button">${T.refuse}</button></div>
      <p class="muted small">${T.notGranting}</p>`;
    document.getElementById('grant').addEventListener('click', e =>
      busy(e.currentTarget, async () => {
        hide();
        const sent = await command('/accounts/me/approvals/' + encodeURIComponent(a.id) + '/grant', {
          body: undefined,
          auth,
        });
        if (!sent) return;
        decision.innerHTML = S.waiting(T.running);
        follow(decision);
      }),
    );
    document.getElementById('refuse').addEventListener('click', e =>
      busy(e.currentTarget, async () => {
        hide();
        const sent = await command('/accounts/me/approvals/' + encodeURIComponent(a.id) + '/refuse', {
          body: undefined,
          auth,
        });
        if (!sent) return;
        decision.innerHTML = `<p class="alert notice">${T.refusedDone}</p>` + backToAssistant(a);
      }),
    );
  }

  // Once approved, the operation runs at once (ADR 119): the page reads the approval until it is settled.
  async function follow(decision) {
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, i < 5 ? 500 : 1500));
      const a = await read();
      if (!a || a.network || a.missing) continue;
      const status = statusOf(a);
      if (status !== 'granted' && status !== 'pending') return decide(a, true);
    }
    decision.innerHTML = `<p class="alert notice" role="status">${T.stillRunning}</p>`;
  }

  // The outcome, in the person's words; a payment's is the provider's page, where the person pays.
  function done(a, back = '') {
    const r = a.result || {};
    if (a.operation === 'PayBooking' && (r.actionUrl || r.payUrl)) {
      // The provider's page, followed only at an https address (S.followable): anything else is not a page to go to.
      const url = S.followable(r.actionUrl || r.payUrl);
      if (!url) return `<p class="alert error">${T.network}</p>`;
      // Back from the provider's page, the bookings page sends the person back to the assistant that asked.
      if (a.client) S.returnTo.keep(a.intentionId, a.client.name);
      setTimeout(() => (location.href = url), 1500);
      return `<p class="alert ok" role="status"><span class="spinner" aria-hidden="true"></span>${T.toProvider}</p><div class="actions"><a class="pill-btn primary" data-leaves href="${esc(url)}">${T.payAtProvider}</a></div>`;
    }
    const where =
      a.operation === 'BookStay' && r.id
        ? `<div class="actions"><a class="pill-btn primary" href="../bookings/${S.keep}#${encodeURIComponent(r.id)}">${T.seeBooking}</a></div>`
        : '';
    return `<p class="alert ok">${T.dones[a.operation] || T.doneGeneric}</p>${where}${back || `<p class="muted">${T.backToAssistant}</p>`}`;
  }

  // What the approval is about, read as the person reads it: the quote of a booking, the listing of a publication or a
  // decision about a listing, the booking of a payment, a cancellation, a change, a refund. Anything else is named only.
  async function intention(a) {
    const el = document.getElementById('intention');
    const kind = T.kinds[a.operation];
    const id = encodeURIComponent(a.intentionId);
    const ledger = (lines, total, cur) =>
      `<table class="ledger-table tabular"><tbody>${(lines || []).map(l => `<tr class="${l.for === 'platform' ? 'zero' : ''}"><td>${esc(S.lineLabel(l.label, T.locale))}</td><td>${money(l.amount, cur)}</td></tr>`).join('')}<tr class="total"><td>${T.total}</td><td>${money(total, cur)}</td></tr></tbody></table>`;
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
      if (kind === 'audience') {
        const args = a.arguments || {};
        const q = new URLSearchParams({ kind: a.intentionId, text: String(args.text || '') });
        if (Array.isArray(args.accountIds) && args.accountIds.length) q.set('accountIds', args.accountIds.join(','));
        const r = await S.call('/team-messages/audience?' + q, { auth });
        if (r.status !== 200) throw new Error();
        el.innerHTML = `<h2>${esc(T.audiences[a.intentionId] || a.intentionId)}</h2>
          <p class="muted">${T.reach.replace('{n}', r.data.recipients)}</p>`;
        return;
      }
      if (kind === 'account') {
        const r = await S.call('/admin/accounts/' + id, { auth });
        if (r.status !== 200) throw new Error();
        const x = r.data;
        el.innerHTML = `<h2>${esc(x.email || a.intentionId)}</h2>
          <p class="muted">${esc((T.accountStatus && T.accountStatus[x.status]) || x.status)}</p>`;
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
      if (kind === 'feature') {
        // The feature as it stands now: the decision asked, its arguments, is shown above it.
        const r = await S.call('/admin/features/' + id, { auth });
        if (r.status !== 200) throw new Error();
        const x = r.data;
        const state = (T.featureStates[x.state] || x.state).replace('{date}', x.until ? day(x.until.slice(0, 10)) : '');
        const named = (x.beneficiaries || []).map(beneficiary);
        el.innerHTML = `<h2>${esc(x.description)}</h2>
          <p class="muted">${esc(x.feature)}</p>
          <p>${T.now} <b>${esc(state)}</b></p>
          ${x.state === 'reserved' ? `<p class="muted">${named.length ? named.join(', ') : T.noBeneficiary}</p>` : ''}`;
        return;
      }
      throw new Error();
    } catch {
      el.innerHTML = `<p class="muted">${T.about.replace('{id}', esc(a.intentionId))}</p>`;
    }
  }
})();
