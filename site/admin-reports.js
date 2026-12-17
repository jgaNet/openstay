// The administrators' moderation queue (ADR 117, ADR 154): the open reports (GET /admin/reports), each dismissed or upheld with a
// note (POST /admin/reports/{id}/dismiss|uphold), and the appeals waiting for an answer (GET /admin/appeals), each confirmed or
// reversed with a note (POST /admin/reports/{id}/appeal/confirm|reverse) by another administrator than the one who decided. The
// note is sent to the people the decision concerns: the page says so beside every note.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../../login/' });
  const esc = S.esc;
  const when = iso => S.when(iso, T.locale);
  const reportsBox = document.getElementById('reports');
  const appealsBox = document.getElementById('appeals');

  if (!S.api) return show('notice', T.prelaunch);
  const auth = S.token.get();
  if (!auth) return void (location.href = '../../login/' + S.keep);
  load();

  async function load() {
    reportsBox.innerHTML = appealsBox.innerHTML = `<p class="muted">${T.loading}</p>`;
    const [r, a] = await Promise.all([S.call('/admin/reports', { auth }), S.call('/admin/appeals', { auth })]);
    if (r.status === 401 || a.status === 401) return (S.token.clear(), (location.href = '../../login/' + S.keep));
    if (r.status === 403 || a.status === 403) {
      reportsBox.innerHTML = `<p class="alert error">${T.notAnAdmin}</p>`;
      appealsBox.innerHTML = '';
      return;
    }
    if (r.status !== 200 || a.status !== 200) {
      reportsBox.innerHTML = `<p class="alert error">${T.network}</p>`;
      appealsBox.innerHTML = '';
      return;
    }
    fill(appealsBox, a.data, T.noAppeal, appealCard);
    fill(reportsBox, r.data, T.noReport, reportCard);
  }

  function fill(box, items, empty, card) {
    if (!items.length) return void (box.innerHTML = `<div class="empty"><p>${empty}</p></div>`);
    box.innerHTML = '';
    items.forEach(item => box.appendChild(card(item)));
  }

  const kind = k => esc(T.kinds[k] || k);
  const noteForm = (act, label, primary) => `
    <form class="report-form" data-act="${act}">
      <div class="field"><label>${T.note}<textarea name="note" rows="3" maxlength="500" required></textarea></label></div>
      <p class="muted small">${T.noteHint}</p>
      <button class="pill-btn${primary ? ' primary' : ''}" type="submit">${label}</button></form>`;

  function reportCard(item) {
    const el = document.createElement('section');
    el.className = 'auth-card listing-card report-item';
    el.innerHTML = `
      <div class="one-head"><div><h3>${kind(item.kind)}</h3><p class="muted">${T.reportedOn.replace('{when}', when(item.createdAt))} · ${esc(item.subjectId)}${item.kind === 'listing' ? ` · <a href="../../listing-history/${S.keep}#${encodeURIComponent(item.subjectId)}" data-history>${esc(T.history)}</a>` : ''}</p></div></div>
      <p>${esc(item.reason)}</p>${item.details ? `<p class="muted">${esc(item.details)}</p>` : ''}
      <details class="report"><summary>${T.uphold}</summary>${noteForm('uphold', T.upholdBtn, true)}</details>
      <details class="report"><summary>${T.dismiss}</summary>${noteForm('dismiss', T.dismissBtn)}</details>`;
    wire(el, act => `/admin/reports/${encodeURIComponent(item.id)}/${act}`);
    return el;
  }

  function appealCard(item) {
    const el = document.createElement('section');
    el.className = 'auth-card listing-card appeal-item';
    el.innerHTML = `
      <div class="one-head"><div><h3>${kind(item.kind)}</h3><p class="muted">${T.appealedOn.replace('{when}', when(item.madeAt))} · ${esc(item.subjectId)}</p></div></div>
      <p class="muted small">${T.decision.replace('{when}', when(item.decidedAt))}</p><p>${esc(item.decisionNote)}</p>
      <p class="muted small">${T.appealReason}</p><p>${esc(item.reason)}</p>
      <details class="report"><summary>${T.confirm}</summary>${noteForm('appeal/confirm', T.confirmBtn)}</details>
      <details class="report"><summary>${T.reverse}</summary>${noteForm('appeal/reverse', T.reverseBtn, true)}</details>`;
    wire(el, act => `/admin/reports/${encodeURIComponent(item.reportId)}/${act}`);
    return el;
  }

  function wire(el, pathOf) {
    el.querySelectorAll('form').forEach(f =>
      f.addEventListener('submit', e => {
        e.preventDefault();
        busy(f.querySelector('button'), async () => {
          hide();
          const act = f.dataset.act;
          const made = await command(pathOf(act), { body: { note: f.elements.note.value.trim() }, auth });
          if (!made) return;
          show('ok', T.done[act]);
          load();
        });
      }),
    );
  }
})();
