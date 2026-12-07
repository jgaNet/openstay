// The administrators' queue of proposed settings (GET /admin/setting-proposals, ADR 124): each wording hosts proposed that the
// list lacks, with the family the host gave and the listings that propose it. The administrator accepts it under a search name,
// a family and its French and English labels (POST /admin/setting-proposals/{id}/accept), merges it into a setting of the list
// (…/merge) or refuses it with a reason the hosts read (…/refuse). Each is decided at once by the API, for every listing that
// proposed the same words, and the proposal leaves the queue.
(() => {
  const T = window.OPENSTAY_UI;
  const S = window.OpenStay;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../../login/' });
  const esc = S.esc;
  const when = iso => S.when(iso, T.locale);
  const list = document.getElementById('queue');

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
    const [r, l] = await Promise.all([
      S.call('/admin/setting-proposals', { auth }),
      S.call('/listing-settings', { language: T.locale }),
    ]);
    if (r.status === 401) return (S.token.clear(), (location.href = '../../login/' + S.keep));
    if (r.status === 403) return void (list.innerHTML = `<p class="alert error">${T.notAnAdmin}</p>`);
    if (r.status !== 200 || l.status !== 200) return void (list.innerHTML = `<p class="alert error">${T.network}</p>`);
    document.getElementById('count').textContent = T.count.replace('{n}', r.data.length);
    if (!r.data.length) return void (list.innerHTML = `<div class="empty"><p>${T.empty}</p></div>`);
    list.innerHTML = '';
    r.data.forEach(item => list.appendChild(card(item, l.data)));
  }

  function card(item, families) {
    const el = document.createElement('section');
    el.className = 'auth-card listing-card';
    const familyOptions = selected =>
      families
        .map(
          f => `<option value="${esc(f.family)}" ${f.family === selected ? 'selected' : ''}>${esc(f.label)}</option>`,
        )
        .join('');
    const settingOptions = families
      .map(
        f =>
          `<optgroup label="${esc(f.label)}">${f.settings
            .map(x => `<option value="${esc(x.name)}">${esc(x.label)}</option>`)
            .join('')}</optgroup>`,
      )
      .join('');
    const familyLabel = (families.find(f => f.family === item.family) || { label: item.family }).label;
    const listings = item.listings
      .map(x => `<li><a href="../../listing/${S.keep}#${encodeURIComponent(x.id)}">${esc(x.title)}</a></li>`)
      .join('');
    el.innerHTML = `
      <div class="one-head"><div><h2>${esc(item.wording)}</h2><p class="muted">${T.openedOn.replace('{when}', when(item.openedAt))} · ${T.family} : ${esc(familyLabel)}</p></div></div>
      <p class="muted small">${T.listings}</p><ul class="doc-list">${listings}</ul>
      <details class="report"><summary>${T.accept}</summary>
        <form class="report-form" data-act="accept">
          <div class="field"><label>${T.name}</label><input name="name" maxlength="40" required pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="${T.namePlaceholder}" /></div>
          <div class="field"><label>${T.family}</label><select name="family">${familyOptions(item.family)}</select></div>
          <div class="field"><label>${T.labelFr}</label><input name="fr" maxlength="40" required value="${esc(item.wording)}" /></div>
          <div class="field"><label>${T.labelEn}</label><input name="en" maxlength="40" required /></div>
          <button class="pill-btn primary" type="submit">${T.acceptBtn}</button></form></details>
      <details class="report"><summary>${T.merge}</summary>
        <form class="report-form" data-act="merge">
          <div class="field"><label>${T.into}</label><select name="into">${settingOptions}</select></div>
          <button class="pill-btn" type="submit">${T.mergeBtn}</button></form></details>
      <details class="report"><summary>${T.refuse}</summary>
        <form class="report-form" data-act="refuse"><div class="field"><label>${T.reason}</label><textarea name="reason" rows="3" maxlength="500" required></textarea></div><p class="muted small">${T.reasonHint}</p><button class="pill-btn" type="submit">${T.refuseBtn}</button></form></details>`;
    el.querySelectorAll('form').forEach(f =>
      f.addEventListener('submit', e => {
        e.preventDefault();
        busy(f.querySelector('button'), async () => {
          hide();
          const act = f.dataset.act;
          const v = name => f.elements[name].value.trim();
          const body =
            act === 'accept'
              ? { name: v('name'), family: v('family'), labels: { fr: v('fr'), en: v('en') } }
              : act === 'merge'
                ? { into: v('into') }
                : { reason: v('reason') };
          const made = await command(`/admin/setting-proposals/${encodeURIComponent(item.id)}/${act}`, { body, auth });
          if (!made) return;
          const setting = act === 'accept' ? v('name') : act === 'merge' ? v('into') : '';
          show(
            'ok',
            T[act === 'accept' ? 'accepted' : act === 'merge' ? 'merged' : 'refused']
              .replace('{wording}', esc(item.wording))
              .replace('{setting}', esc(setting)),
          );
          load();
        });
      }),
    );
    return el;
  }
})();
