// The administrators' page of the reservable features (the feature-reservations storm, ADR 223): each feature the code declares
// reservable (GET /admin/features), how it stands — never reserved and open to everyone, reserved until a date to its
// beneficiaries, or open to everyone for good — and the decisions on it, each answered at once by the API: reserve it to accounts
// (found by their email, GET /admin/accounts?email=) and organisations (by their id) until a date at most twelve months away
// (POST /admin/features/{name}/reserve), add a beneficiary (…/beneficiaries), take one out (…/beneficiaries/{kind:id}/remove),
// extend the reservation (…/extend), open the feature to everyone now (…/open). The rules are the domain's: the page shows its
// refusals by name, in plain words.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../../login/' });
  const esc = S.esc;
  const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');
  const day = iso => S.day(String(iso).slice(0, 10), T.locale);
  const list = document.getElementById('features');
  const emails = new Map();

  if (!S.api) return show('notice', T.prelaunch);
  const auth = S.token.get();
  if (!auth) return void (location.href = '../../login/' + S.keep);
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  load();

  /** A calendar day `months` months from today, on this device; the server decides on its own clock. */
  const monthsAhead = months => {
    const d = new Date();
    d.setMonth(d.getMonth() + months);
    return d.toISOString().slice(0, 10);
  };
  const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

  async function load() {
    list.innerHTML = `<p class="muted">${T.loading}</p>`;
    const r = await S.call('/admin/features', { auth });
    if (r.status === 401) return (S.token.clear(), (location.href = '../../login/' + S.keep));
    if (r.status === 403) return void (list.innerHTML = `<p class="alert error">${T.notAnAdmin}</p>`);
    if (r.status !== 200 || !Array.isArray(r.data))
      return void (list.innerHTML = `<p class="alert error">${T.network}</p>`);
    document.getElementById('count').textContent = fill(T.count, { n: r.data.length });
    if (!r.data.length) return void (list.innerHTML = `<div class="empty"><p>${T.empty}</p></div>`);
    await names(r.data.flatMap(f => f.beneficiaries).filter(b => b.kind === 'account'));
    list.innerHTML = '';
    r.data.forEach(feature => list.appendChild(card(feature)));
  }

  /** The emails of the accounts named, read once each, so that a beneficiary reads as a person and not an id. */
  async function names(accounts) {
    await Promise.all(
      accounts
        .filter(b => !emails.has(b.id))
        .map(async b => {
          const r = await S.call('/admin/accounts/' + encodeURIComponent(b.id), { auth });
          emails.set(b.id, r.status === 200 && r.data && r.data.email ? r.data.email : null);
        }),
    );
  }

  const who = b =>
    b.kind === 'account' && emails.get(b.id)
      ? fill(T.accountNamed, { email: emails.get(b.id) })
      : fill(T.kinds[b.kind] || '{id}', { id: b.id });

  const stateOf = f =>
    f.state === 'reserved'
      ? fill(T.states.reserved, { date: day(f.until) })
      : f.state === 'open'
        ? fill(T.states.open, { date: f.openedAt ? day(f.openedAt) : '' })
        : T.states.unreserved;

  const dateField = (name, label, hint) =>
    `<div class="field"><label>${label}<input type="date" name="${name}" required min="${tomorrow()}" max="${monthsAhead(12)}" /></label><span class="hint">${hint}</span></div>`;

  const beneficiaryField = () => `
    <div class="field"><label>${T.kind}<select name="kind"><option value="account">${T.kindAccount}</option><option value="organisation">${T.kindOrganisation}</option></select></label></div>
    <div class="field"><label>${T.value}<input name="value" required autocomplete="off" /></label></div>`;

  function card(f) {
    const el = document.createElement('section');
    el.className = 'auth-card listing-card feature-item';
    el.dataset.feature = f.feature;
    const beneficiaries =
      f.state !== 'reserved'
        ? ''
        : f.beneficiaries.length
          ? `<p class="muted small">${T.beneficiaries}</p><ul class="doc-list beneficiaries">${f.beneficiaries
              .map(
                b =>
                  `<li><span>${esc(who(b))}</span> <button class="pill-btn" type="button" data-remove="${esc(b.kind + ':' + b.id)}">${T.remove}</button></li>`,
              )
              .join('')}</ul>`
          : `<p class="muted">${T.noBeneficiary}</p>`;
    const forms =
      f.state === 'unreserved'
        ? `<details class="report"><summary>${T.reserve}</summary>
            <form class="report-form" data-act="reserve">
              <div class="field"><label>${T.accounts}<textarea name="accounts" rows="2" autocomplete="off"></textarea></label></div>
              <div class="field"><label>${T.organisations}<textarea name="organisations" rows="2" autocomplete="off"></textarea></label></div>
              ${dateField('until', T.until, T.untilHint)}
              <button class="pill-btn primary" type="submit">${T.reserveBtn}</button></form></details>`
        : f.state === 'reserved'
          ? `<details class="report"><summary>${T.add}</summary>
              <form class="report-form" data-act="add">${beneficiaryField()}
                <button class="pill-btn primary" type="submit">${T.addBtn}</button></form></details>
            <details class="report"><summary>${T.extend}</summary>
              <form class="report-form" data-act="extend">${dateField('until', T.newEnd, T.extendHint)}
                <button class="pill-btn" type="submit">${T.extendBtn}</button></form></details>`
          : '';
    const opening =
      f.state === 'open'
        ? ''
        : `<details class="report"><summary>${T.open}</summary>
            <form class="report-form" data-act="open"><p class="alert error">${T.openWarning}</p>
              <button class="pill-btn" type="submit">${T.openBtn}</button></form></details>`;
    el.innerHTML = `
      <div class="one-head"><div><h2>${esc(f.description)}</h2><p class="muted">${esc(f.feature)}</p></div></div>
      <p class="feature-state"><b>${esc(stateOf(f))}</b></p>
      ${beneficiaries}${forms}${opening}`;

    const path = act => `/admin/features/${encodeURIComponent(f.feature)}/${act}`;
    const done = (text, values) => {
      show('ok', esc(fill(text, { feature: f.description, ...values })));
      load();
    };
    el.querySelectorAll('[data-remove]').forEach(button =>
      button.addEventListener('click', () =>
        busy(button, async () => {
          hide();
          const named = button.dataset.remove;
          const label = button.previousElementSibling.textContent;
          const made = await command(path(`beneficiaries/${encodeURIComponent(named)}/remove`), { body: {}, auth });
          if (made) done(T.removed, { who: label });
        }),
      ),
    );
    el.querySelectorAll('form').forEach(form =>
      form.addEventListener('submit', e => {
        e.preventDefault();
        busy(form.querySelector('button[type="submit"]'), async () => {
          hide();
          const act = form.dataset.act;
          const v = name => form.elements[name].value.trim();
          if (act === 'reserve') {
            const lines = text => text.split(/[\n,;]+/).map(x => x.trim()).filter(Boolean); // prettier-ignore
            const accounts = await Promise.all(lines(v('accounts')).map(account));
            if (accounts.includes(null)) return;
            const beneficiaries = [
              ...accounts.map(id => ({ kind: 'account', id })),
              ...lines(v('organisations')).map(id => ({ kind: 'organisation', id })),
            ];
            const made = await command(path('reserve'), { body: { beneficiaries, until: v('until') }, auth });
            if (made) done(T.reserved, { date: day(made.result.until || v('until')) });
          } else if (act === 'add') {
            const kind = v('kind');
            const id = kind === 'account' ? await account(v('value')) : v('value');
            if (!id) return;
            const made = await command(path('beneficiaries'), { body: { beneficiary: { kind, id } }, auth });
            if (made) done(T.added, { who: v('value') });
          } else if (act === 'extend') {
            const made = await command(path('extend'), { body: { until: v('until') }, auth });
            if (made) done(T.extended, { date: day(made.result.until || v('until')) });
          } else {
            const made = await command(path('open'), { body: {}, auth });
            if (made) done(T.opened);
          }
        });
      }),
    );
    return el;
  }

  /** The id of the account with that email, or null once the page said why it has none. */
  async function account(email) {
    const r = await S.call('/admin/accounts?email=' + encodeURIComponent(email), { auth });
    if (r.status === 401) return (S.token.clear(), (location.href = '../../login/' + S.keep), null);
    if (r.status === 403) return (show('error', T.errors.NotAllowed), null);
    if (r.status === 404) return (show('error', esc(fill(T.noAccount, { email }))), null);
    if (r.status !== 200) return (show('error', T.network), null);
    emails.set(r.data.id, r.data.email);
    return r.data.id;
  }
})();
