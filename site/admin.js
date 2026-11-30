// The administrators' queue of verification requests (GET /admin/verification-requests): each request with its
// listing, its host, when it was asked and its documents, which the administrator opens one by one
// (GET /admin/listings/{id}/verification-documents/{document}, the bytes), then verifies the listing with a note
// (POST /admin/listings/{id}/verify) or refuses the request with a reason the host reads
// (POST /admin/listings/{id}/verification/refuse). Both are decided at once by the API; the documents are
// discarded with the decision (ADR 106), so the request leaves the queue.
(() => {
  const T = window.OPENSTAY_UI;
  const S = window.OpenStay;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../../login/' });
  const esc = S.esc;
  const when = iso => S.when(iso, T.locale);
  const list = document.getElementById('queue');
  const opened = new Map();

  if (!S.api) return show('notice', T.prelaunch);
  const auth = S.token.get();
  if (!auth) return void (location.href = '../../login/' + S.keep);
  document.getElementById('signout').addEventListener('click', () => {
    S.token.clear();
    location.href = '../../' + S.keep;
  });
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  load();

  async function load() {
    list.innerHTML = `<p class="muted">${T.loading}</p>`;
    const r = await S.call('/admin/verification-requests', { auth });
    if (r.status === 401) return (S.token.clear(), (location.href = '../../login/' + S.keep));
    if (r.status === 403) return void (list.innerHTML = `<p class="alert error">${T.notAnAdmin}</p>`);
    if (r.status !== 200) return void (list.innerHTML = `<p class="alert error">${T.network}</p>`);
    document.getElementById('count').textContent = T.count.replace('{n}', r.data.length);
    if (!r.data.length) return void (list.innerHTML = `<div class="empty"><p>${T.empty}</p></div>`);
    list.innerHTML = '';
    r.data.forEach(item => list.appendChild(card(item)));
  }

  function card(item) {
    const el = document.createElement('section');
    el.className = 'auth-card listing-card';
    el.id = 'req-' + item.listingId;
    const docs = (item.documents || [])
      .map(
        d =>
          `<li><b>${esc(T.kinds[d.kind] || d.kind)}</b> · ${esc(d.name)} · ${esc(d.type)} · ${Math.max(1, Math.round(d.size / 1024))} ko · ${when(d.sentAt)} <button class="linkbtn small-btn" type="button" data-doc="${esc(d.id)}">${T.open}</button></li>`,
      )
      .join('');
    el.innerHTML = `
      <div class="one-head"><div><h2>${esc(item.title)}</h2><p class="muted">${T.askedOn.replace('{when}', when(item.requestedAt))} · ${T.host} <span class="tabular">${esc(item.hostId)}</span> · <a href="../../listing/${S.keep}#${encodeURIComponent(item.listingId)}">${T.seePage}</a></p></div></div>
      <ul class="doc-list">${docs || `<li class="muted">${T.noDocs}</li>`}</ul>
      <div class="viewer" hidden></div>
      <details class="report"><summary>${T.verify}</summary>
        <form class="report-form" data-act="verify"><div class="field"><label>${T.note}</label><textarea name="note" rows="3" maxlength="500" required placeholder="${T.notePlaceholder}"></textarea></div><button class="pill-btn primary" type="submit">${T.verifyBtn}</button></form></details>
      <details class="report"><summary>${T.refuse}</summary>
        <form class="report-form" data-act="refuse"><div class="field"><label>${T.reason}</label><textarea name="reason" rows="3" maxlength="500" required placeholder="${T.reasonPlaceholder}"></textarea></div><p class="muted small">${T.reasonHint}</p><button class="pill-btn" type="submit">${T.refuseBtn}</button></form></details>`;
    el.querySelectorAll('button[data-doc]').forEach(b =>
      b.addEventListener('click', () => openDocument(item.listingId, b.dataset.doc, el.querySelector('.viewer'), b)),
    );
    el.querySelectorAll('form').forEach(f =>
      f.addEventListener('submit', e => {
        e.preventDefault();
        busy(f.querySelector('button'), async () => {
          hide();
          const act = f.dataset.act;
          const text = f.elements[act === 'verify' ? 'note' : 'reason'].value.trim();
          const made = await command(
            act === 'verify'
              ? `/listings/${encodeURIComponent(item.listingId)}/verify`.replace('/listings/', '/admin/listings/')
              : `/admin/listings/${encodeURIComponent(item.listingId)}/verification/refuse`,
            { body: act === 'verify' ? { note: text } : { reason: text }, auth },
          );
          if (!made) return;
          show(
            'ok',
            act === 'verify'
              ? T.verified.replace('{title}', esc(item.title))
              : T.refused.replace('{title}', esc(item.title)),
          );
          revoke(item.listingId);
          load();
        });
      }),
    );
    return el;
  }

  // The bytes come with the token, so the page fetches them itself and shows them in the card; an object URL that is
  // revoked when the card goes.
  async function openDocument(listingId, documentId, viewer, button) {
    hide();
    const label = button.textContent;
    button.disabled = true;
    button.textContent = T.working;
    try {
      const response = await fetch(
        S.api +
          `/admin/listings/${encodeURIComponent(listingId)}/verification-documents/${encodeURIComponent(documentId)}`,
        { headers: { authorization: 'Bearer ' + auth } },
      );
      if (response.status === 401) return (S.token.clear(), void (location.href = '../../login/' + S.keep));
      if (!response.ok) return show('error', response.status === 404 ? T.docGone : T.network);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      (opened.get(listingId) || opened.set(listingId, []).get(listingId)).push(url);
      viewer.hidden = false;
      viewer.innerHTML =
        blob.type === 'application/pdf'
          ? `<object data="${url}" type="application/pdf" class="doc-frame">${T.pdfFallback}</object><p><a href="${url}" target="_blank" rel="noopener">${T.openTab}</a></p>`
          : `<img src="${url}" alt="" class="doc-image" /><p><a href="${url}" target="_blank" rel="noopener">${T.openTab}</a></p>`;
    } catch {
      show('error', T.network);
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  }
  function revoke(listingId) {
    (opened.get(listingId) || []).forEach(u => URL.revokeObjectURL(u));
    opened.delete(listingId);
  }
})();
