// The administrators' moderation (site/admin/moderation/): the open reports, the oldest first (GET /admin/reports) — a listing's
// and an experience's with a link to the page reported, a message's, a review's or a passport photo's named — each upheld or
// dismissed with a note (POST /admin/reports/{id}/uphold, .../dismiss), decided at once by the API; upholding a report of a listing
// or an experience suspends it. An experience moderation suspended is reinstated here with a note saying why
// (POST /admin/experiences/{id}/reinstate), from its page's link (`#experience/<id>`) or by its id. The page decides nothing:
// every refusal is the rule's name, in the page's words, and what a reporter wrote is shown as text.
(() => {
  'use strict';
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../../login/' });
  const esc = S.esc;
  const when = iso => S.when(iso, T.locale);
  const queue = document.getElementById('queue');
  const reinstate = document.getElementById('reinstate');
  const fill = (str, v) => str.replace(/\{(\w+)\}/g, (_, k) => (v[k] === undefined ? '' : String(v[k])));

  if (!S.api) return show('notice', T.prelaunch);
  const auth = S.token.get();
  const here = location.pathname + location.search + location.hash;
  if (!auth)
    return void (location.href = '../../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(here));
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  reinstateForm();
  load();

  async function load() {
    queue.innerHTML = `<p class="muted">${T.loading}</p>`;
    const r = await S.call('/admin/reports', { auth }).catch(() => ({ status: 0 }));
    if (r.status === 401) return (S.token.clear(), (location.href = '../../login/' + S.keep));
    if (r.status === 403) {
      reinstate.hidden = true;
      return void (queue.innerHTML = `<p class="alert error">${T.notAnAdmin}</p>`);
    }
    if (r.status !== 200 || !Array.isArray(r.data)) return void (queue.innerHTML = `<p class="alert error">${T.network}</p>`); // prettier-ignore
    document.getElementById('count').textContent = fill(T.count, { n: r.data.length });
    if (!r.data.length) return void (queue.innerHTML = `<div class="empty"><p>${T.empty}</p></div>`);
    queue.innerHTML = '';
    r.data.forEach(item => queue.appendChild(card(item)));
  }

  /** The page a report's subject is read at, for a listing and an experience. */
  const subjectPage = item =>
    item.kind === 'listing'
      ? `../../listing/${S.keep}#${encodeURIComponent(item.subjectId)}`
      : item.kind === 'experience'
        ? `../../experience/${S.keep}#${encodeURIComponent(item.subjectId)}`
        : null;

  function card(item) {
    const el = document.createElement('section');
    el.className = 'auth-card listing-card report-card';
    el.id = 'report-' + item.id;
    el.dataset.kind = item.kind;
    const page = subjectPage(item);
    el.innerHTML = `
      <div class="one-head"><div><h2>${esc(T.kinds[item.kind] || item.kind)}</h2>
        <p class="muted">${fill(T.reportedOn, { when: esc(when(item.createdAt)) })} · ${T.reason} <b>${esc(T.reasons[item.reason] || item.reason)}</b>${page ? ` · <a href="${page}" target="_blank" rel="noopener">${T.seeSubject}</a>` : ''}</p></div></div>
      ${item.details ? `<blockquote class="muted report-details">${esc(item.details)}</blockquote>` : ''}
      ${item.kind === 'listing' || item.kind === 'experience' ? `<p class="muted small">${T.upholdSuspends}</p>` : ''}
      <details class="report"><summary>${T.uphold}</summary>
        <form class="report-form" data-act="uphold"><div class="field"><label for="u-${esc(item.id)}">${T.note}</label><textarea id="u-${esc(item.id)}" name="note" rows="3"></textarea></div><button class="pill-btn primary" type="submit">${T.upholdBtn}</button></form></details>
      <details class="report"><summary>${T.dismiss}</summary>
        <form class="report-form" data-act="dismiss"><div class="field"><label for="d-${esc(item.id)}">${T.note}</label><textarea id="d-${esc(item.id)}" name="note" rows="3"></textarea></div><button class="pill-btn" type="submit">${T.dismissBtn}</button></form></details>`;
    el.querySelectorAll('form').forEach(f =>
      f.addEventListener('submit', e => {
        e.preventDefault();
        busy(f.querySelector('button'), async () => {
          hide();
          const act = f.dataset.act;
          const made = await command(`/admin/reports/${encodeURIComponent(item.id)}/${act}`, {
            body: { note: f.elements.note.value },
            auth,
          });
          if (!made) return;
          show('ok', act === 'uphold' ? T.upheld : T.dismissed);
          load();
        });
      }),
    );
    return el;
  }

  // ---- an experience moderation suspended, reinstated with a note: named by the link of its page, or by its id -------------
  function reinstateForm() {
    const named = /^#experience\/(.+)$/.exec(location.hash);
    reinstate.innerHTML = `<h2>${T.reinstate.title}</h2><p class="muted small">${T.reinstate.hint}</p>
      <form class="report-form" id="reinstate-form" novalidate>
        <div class="field"><label for="ri-id">${T.reinstate.id}</label><input id="ri-id" name="id" type="text" value="${esc(named ? decodeURIComponent(named[1]) : '')}" /></div>
        <p class="muted small" id="ri-what" role="status"></p>
        <div class="field"><label for="ri-note">${T.note}</label><textarea id="ri-note" name="note" rows="3"></textarea></div>
        <button class="pill-btn primary" type="submit">${T.reinstate.button}</button>
      </form>`;
    const form = document.getElementById('reinstate-form');
    const what = document.getElementById('ri-what');
    // What the id names, read as an administrator reads it: its title, and whether it is suspended.
    const describe = async () => {
      const id = form.elements.id.value.trim();
      what.textContent = '';
      if (!id) return;
      const r = await S.call('/experiences/' + encodeURIComponent(id), { auth, language: T.lang }).catch(() => ({ status: 0 })); // prettier-ignore
      if (form.elements.id.value.trim() !== id) return;
      if (r.status !== 200) return void (what.textContent = T.reinstate.unknown);
      what.textContent = fill(r.data.suspendedAt ? T.reinstate.suspended : T.reinstate.notSuspended, {
        title: r.data.title || T.untitled,
      });
    };
    form.elements.id.addEventListener('change', describe);
    if (named) {
      describe();
      reinstate.scrollIntoView();
    }
    form.addEventListener('submit', e => {
      e.preventDefault();
      busy(form.querySelector('button'), async () => {
        hide();
        const id = form.elements.id.value.trim();
        if (!id) return show('error', T.reinstate.needId);
        const made = await command('/admin/experiences/' + encodeURIComponent(id) + '/reinstate', {
          body: { note: form.elements.note.value },
          auth,
        });
        if (!made) return;
        show('ok', T.reinstate.done);
        form.elements.note.value = '';
        describe();
      });
    });
  }
})();
