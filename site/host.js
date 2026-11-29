// My listings, for a host: each listing with where its verification stands (GET /listings/{id}/verification), the two
// documents to send (POST /listings/{id}/verification-documents, the file as bytes), the request
// (POST /listings/{id}/verification-request), the refusal's reason, the verification's date. The page decides
// nothing: every state and refusal is the API's, in the page's words. The documents are read by an administrator
// only and discarded at the decision (ADR 106); the page says so.
(() => {
  const T = window.OPENSTAY_UI;
  const S = window.OpenStay;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../login/' });
  const esc = S.esc;
  const when = iso => S.when(iso, T.locale);
  const list = document.getElementById('list');

  if (!S.api) return show('notice', T.prelaunch);
  const auth = S.token.get();
  if (!auth) return void (location.href = '../login/' + S.keep);
  document.getElementById('signout').addEventListener('click', () => {
    S.token.clear();
    location.href = '../' + S.keep;
  });
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  load();

  async function load() {
    list.innerHTML = `<p class="muted">${T.loading}</p>`;
    const r = await S.call('/listings/mine', { auth });
    if (r.status === 401) return (S.token.clear(), (location.href = '../login/' + S.keep));
    if (r.status === 403)
      return void (list.innerHTML = `<div class="empty"><p>${T.notAHost}</p><a class="pill-btn primary" href="../signup/?role=host">${T.becomeHost}</a></div>`);
    if (r.status !== 200) return void (list.innerHTML = `<p class="alert error">${T.network}</p>`);
    if (!r.data.length) return void (list.innerHTML = `<div class="empty"><p>${T.none}</p></div>`);
    list.innerHTML = '';
    for (const l of r.data) {
      const card = document.createElement('section');
      card.className = 'auth-card listing-card';
      card.id = 'l-' + l.id;
      card.innerHTML = `<div class="one-head"><div><h2>${esc(l.title)}</h2><p class="muted">${esc(l.city)} · <a href="../listing/${S.keep}#${encodeURIComponent(l.id)}">${T.seePage}</a></p></div><div>${pill(l.status)}</div></div><div class="verification"><p class="muted">${T.loading}</p></div>`;
      list.appendChild(card);
      verification(l, card.querySelector('.verification'));
    }
  }
  const pill = (s, cls) => `<span class="pill ${cls || s}">${esc(T.status[s] || s)}</span>`;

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
