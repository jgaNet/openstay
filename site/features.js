// The features reserved now (the feature-reservations storm, ADR 222), as anyone reads them (GET /features/reserved): what each
// does and the day it opens to everyone, never who funded it. Signed in, the page also says which of them are reserved to the
// account or to an organisation it belongs to (GET /features/mine), under #mine, where a reservation's notice sends its
// beneficiaries thirty days before its end.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const esc = S.esc;
  const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');
  const day = iso => S.day(String(iso).slice(0, 10), T.locale);
  const reserved = document.getElementById('reserved');
  const mine = document.getElementById('mine');
  const mineList = document.getElementById('mine-list');

  if (!S.api) return void (reserved.innerHTML = `<p class="alert notice">${T.prelaunch}</p>`);
  load();

  const item = (f, extra = '') =>
    `<li class="auth-card feature-item"><h3>${esc(f.description)}</h3><p>${esc(fill(T.opensOn, { date: day(f.until) }))}</p>${extra}</li>`;

  async function load() {
    reserved.innerHTML = `<p class="muted">${T.loading}</p>`;
    const r = await S.call('/features/reserved');
    if (r.status !== 200 || !Array.isArray(r.data)) reserved.innerHTML = `<p class="alert error">${T.network}</p>`;
    else
      reserved.innerHTML = r.data.length
        ? `<ul class="feature-list">${r.data.map(f => item(f)).join('')}</ul>`
        : `<div class="empty"><p>${T.empty}</p></div>`;
    await own();
  }

  /** The reservations the signed-in account benefits from, and which of its own each names. */
  async function own() {
    const auth = S.token.get();
    if (!auth) return;
    const [r, o] = await Promise.all([S.call('/features/mine', { auth }), S.call('/organisations/mine', { auth })]);
    if (r.status === 401) return S.token.clear();
    mine.hidden = false;
    if (r.status !== 200 || !Array.isArray(r.data))
      return void (mineList.innerHTML = `<p class="alert error">${T.network}</p>`);
    const organisations = new Map(o.status === 200 && Array.isArray(o.data) ? o.data.map(x => [x.id, x.name]) : []);
    const named = b =>
      b.kind === 'account'
        ? T.yourAccount
        : organisations.has(b.id)
          ? fill(T.organisationNamed, { name: organisations.get(b.id) })
          : T.yourOrganisation;
    mineList.innerHTML = r.data.length
      ? `<ul class="feature-list">${r.data
          .map(f =>
            item(f, `<p class="muted">${esc(fill(T.reservedTo, { who: f.beneficiaries.map(named).join(', ') }))}</p>`),
          )
          .join('')}</ul><p class="muted small">${T.extendHow}</p>`
      : `<div class="empty"><p>${T.noneMine}</p></div>`;
    if (location.hash === '#mine') mine.scrollIntoView();
  }
})();
