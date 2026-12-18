// Joining a trip by its invitation link (ADR 175): the link's secret is the hash (#<invitation>), never sent to a server in
// the address; what the trip is (GET /trip-invitations/{invitation}, no sign-in) is shown first, then a signed-in account
// joins it (POST /trip-invitations/{invitation}/join, answered at once with the trip's id) and the trip opens. Someone not
// signed in is sent to sign in and brought back here.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, command, busy } = S.page({ T, alertBox, loginHref: '../../login/' });
  const body = document.getElementById('join-body');
  const esc = S.esc;
  const day = iso => S.day(iso, T.locale);
  const invitation = decodeURIComponent(location.hash.slice(1));
  const back = encodeURIComponent(location.pathname + location.hash);
  const withKeep = (path, query) => path + (S.keep ? S.keep + '&' : '?') + query;

  if (!S.api) {
    show('notice', T.prelaunch);
    return;
  }
  if (!invitation) {
    body.innerHTML = `<p class="alert error">${esc(T.noInvitation)}</p>`;
    return;
  }

  (async () => {
    body.innerHTML = `<p class="muted">${esc(T.loading)}</p>`;
    const { status, data } = await S.call('/trip-invitations/' + encodeURIComponent(invitation)).catch(() => ({
      status: 0,
    }));
    if (status === 404) return void (body.innerHTML = `<p class="alert error">${esc(T.invalid)}</p>`);
    if (status !== 200 || !data) return void (body.innerHTML = `<p class="alert error">${esc(T.network)}</p>`);
    const auth = S.token.get();
    const count = (data.members > 1 ? T.membersCount[1] : T.membersCount[0]).replace('{n}', data.members);
    body.innerHTML = `
      <p class="muted">${esc(T.invited)}</p>
      <h1>${esc(data.name)}</h1>
      <p class="lede">${esc(T.dates.replace('{from}', day(data.from)).replace('{to}', day(data.to)))} · ${esc(count)}</p>
      <p>${esc(T.what)}</p>
      ${
        auth
          ? `<button type="button" class="pill-btn primary" id="join">${esc(T.join)}</button>`
          : `<p class="actions"><a class="pill-btn primary" href="${esc(withKeep('../../login/', 'next=' + back))}">${esc(T.signIn)}</a>
             <a class="pill-btn" href="${esc(withKeep('../../signup/', 'next=' + back))}">${esc(T.signUp)}</a></p>`
      }`;
    const join = document.getElementById('join');
    if (!join) return;
    join.addEventListener('click', () =>
      busy(join, async () => {
        const outcome = await command('/trip-invitations/' + encodeURIComponent(invitation) + '/join', { auth });
        if (outcome) location.href = '../' + S.keep + '#' + encodeURIComponent(outcome.result.id);
      }),
    );
  })();
})();
