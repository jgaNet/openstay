// An administrator takes control of an account (ADR 125): finds it by its email (GET /admin/accounts?email=), gives a reason,
// and acts as it for an hour (POST /admin/acting), on every page of the site; the account is emailed, the audit log keeps it.
// The administrator's own account needs two-factor authentication. While acting, every page says so, with a way to stop.
(() => {
  const T = window.OPENSTAY_UI;
  const S = window.OpenStay;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../../login/' });
  const esc = S.esc;
  const box = document.getElementById('acting');

  if (!S.api) return show('notice', T.prelaunch);
  const auth = S.token.get();
  if (!auth)
    return void (location.href =
      '../../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(location.pathname));
  document.getElementById('signout').addEventListener('click', () => {
    S.token.clear();
    location.href = '../../' + S.keep;
  });
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));

  // Already acting as someone: this page is the administrator's, not the account's.
  const current = S.acting.get();
  if (current) {
    box.innerHTML = `<p class="alert notice">${T.already.replace('{email}', esc(current.email || current.accountId))}</p>
      <div class="actions"><button class="pill-btn primary" id="stop" type="button">${T.stop}</button></div>`;
    document.getElementById('stop').addEventListener('click', e =>
      busy(e.currentTarget, async () => {
        await S.acting.stop();
        location.reload();
      }),
    );
    return;
  }

  box.innerHTML = `<form id="find" class="auth-card" novalidate>
      <div class="field"><label for="email">${T.email}</label><input id="email" name="email" type="email" autocomplete="off" required /></div>
      <button class="pill-btn primary" type="submit">${T.find}</button>
    </form>
    <div id="found"></div>`;
  document.getElementById('find').addEventListener('submit', e => {
    e.preventDefault();
    busy(e.target.querySelector('button'), async () => {
      hide();
      const email = e.target.elements.email.value.trim();
      const found = document.getElementById('found');
      found.innerHTML = '';
      const r = await S.call('/admin/accounts?email=' + encodeURIComponent(email), { auth });
      if (r.status === 401) return (S.token.clear(), (location.href = '../../login/' + S.keep));
      if (r.status === 403) return show('error', T.errors.NotAllowed);
      if (r.status === 404) return show('error', T.noAccount);
      if (r.status !== 200) return show('error', T.network);
      account(r.data, found);
    });
  });

  function account(a, found) {
    const roles = (a.roles || []).map(x => T.roles[x] || x).join(', ');
    found.innerHTML = `<section class="auth-card">
        <h2>${esc(a.email)}</h2>
        <p class="muted">${esc(roles)}${a.twoFactor ? ' · ' + T.twoFactor : ''}${a.suspended ? ' · ' + T.suspended : ''}</p>
        <form id="start" novalidate>
          <div class="field"><label for="reason">${T.reason}</label><textarea id="reason" name="reason" rows="3" minlength="10" maxlength="500" required placeholder="${esc(T.reasonHint)}"></textarea></div>
          <p class="alert notice">${T.warning}</p>
          <button class="pill-btn primary" type="submit">${T.start}</button>
        </form>
      </section>`;
    document.getElementById('start').addEventListener('submit', e => {
      e.preventDefault();
      busy(e.target.querySelector('button'), async () => {
        hide();
        const made = await command('/admin/acting', {
          body: { accountId: a.id, reason: e.target.elements.reason.value.trim() },
          auth,
        });
        if (!made) return;
        const session = made.result;
        S.acting.start(
          { id: session.id, token: session.token, accountId: a.id, email: a.email, endsAt: session.endsAt },
          auth,
        );
        location.href = '../../account/' + S.keep;
      });
    });
  }
})();
