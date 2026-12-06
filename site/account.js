// The account pages: sign-up, sign-in, my account. The client is api.js; the texts are the page's OPENSTAY_UI.
(() => {
  const T = window.OPENSTAY_UI;
  const S = window.OpenStay;
  const kind = document.body.dataset.page;
  const alertBox = document.getElementById('alert');
  const { show, hide, reason, command, busy } = S.page({
    T,
    alertBox,
    loginHref: kind === 'account' ? '../login/' : '',
  });
  // After signing in, back to the page that asked for it (a path of this site), or to the account.
  const next = S.params.get('next');
  const toAccount = () => {
    location.href = next && /^\/(?!\/)/.test(next) ? next : '../account/' + S.keep;
  };

  if (!S.api) {
    show('notice', T.prelaunch);
    document.querySelectorAll('button[type=submit], #ver-send, #terms-accept').forEach(b => (b.disabled = true));
    return;
  }
  document.getElementById('signout')?.addEventListener('click', () => {
    S.token.clear();
    location.href = '../' + S.keep;
  });
  document.querySelectorAll('.pw button').forEach(b =>
    b.addEventListener('click', () => {
      const input = b.parentElement.querySelector('input');
      const shown = input.type === 'text';
      input.type = shown ? 'password' : 'text';
      b.textContent = shown ? T.show : T.hide;
    }),
  );
  if (kind === 'account') return accountPage();
  return authPage();

  // ---- sign-up and sign-in -------------------------------------------------------------------------------------
  function authPage() {
    const form = document.getElementById('form');
    const submit = document.getElementById('submit');
    const signed = document.getElementById('signed');
    const existing = S.token.get();
    if (existing)
      S.call('/accounts/me', { auth: existing }).then(me => {
        if (me.status === 200) {
          form.hidden = true;
          signed.hidden = false;
          signed.querySelector('.who').textContent = me.data.email;
          signed.querySelector('.roles-line').textContent = T.rolesLine(me.data.roles || []);
        } else S.token.clear();
      });
    document
      .querySelectorAll('.switch a')
      .forEach(a => a.setAttribute('href', a.getAttribute('href') + location.search));
    const role = S.params.get('role');
    if (role) form.querySelectorAll('input[name=roles]').forEach(c => c.value === role && (c.checked = true));

    form.addEventListener('submit', e => {
      e.preventDefault();
      hide();
      busy(submit, async () => {
        const email = form.elements.email.value.trim();
        const password = form.elements.password.value;
        if (kind === 'signup') {
          const roles = [...form.querySelectorAll('input[name=roles]:checked')].map(c => c.value);
          if (!roles.length) return show('error', T.errors.InvalidRoles);
          if (form.elements.confirm && form.elements.confirm.value !== password) return show('error', T.mismatch);
          const made = await command('/accounts', {
            body: { email, password, roles, language: document.documentElement.lang },
          });
          if (!made) return;
          const login = await S.call('/accounts/login', { method: 'POST', body: { email, password } });
          if (login.status === 200 && login.data && login.data.token) {
            S.token.set(login.data.token);
            show('ok', T.created);
            setTimeout(toAccount, 900);
          } else show('ok', T.createdSignIn);
          return;
        }
        const body = { email, password };
        const code = form.elements.code && form.elements.code.value.trim();
        if (code) {
          if (/^[0-9]{6}$/.test(code)) body.code = code;
          else body.recoveryCode = code;
        }
        const login = await S.call('/accounts/login', { method: 'POST', body });
        if (login.status === 200 && login.data && login.data.token) {
          S.token.set(login.data.token);
          show('ok', T.welcome);
          setTimeout(toAccount, 600);
        } else if (login.status === 401 && login.data && login.data.twoFactorRequired) {
          document.getElementById('twofactor').hidden = false;
          form.elements.code.focus();
          show('notice', T.needCode);
        } else if (login.status === 401) show('error', T.badCredentials);
        else if (login.status === 400) show('error', T.badShape);
        else show('error', reason(login.data && login.data.error));
      });
    });
  }

  // ---- my account ------------------------------------------------------------------------------------------------
  async function accountPage() {
    const auth = S.token.get();
    if (!auth) {
      location.href = '../login/' + S.keep;
      return;
    }
    const L = T.labels;
    const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');
    let me;
    async function refresh() {
      const r = await S.call('/accounts/me', { auth });
      if (r.status !== 200) {
        S.token.clear();
        location.href = '../login/' + S.keep;
        return false;
      }
      me = r.data;
      document.getElementById('me-email').textContent = me.email;
      document.getElementById('me-roles').textContent = (me.roles || []).map(x => T.roleNames[x] || x).join(', ');
      for (const id of ['my-listings', 'my-hotels']) {
        const link = document.getElementById(id);
        if (link) link.hidden = !(me.roles || []).includes('host');
      }
      const select = document.getElementById('language');
      if (me.language && [...select.options].some(o => o.value === me.language)) select.value = me.language;
      document.getElementById('ver-tag').hidden = !me.emailVerified;
      document.getElementById('ver-todo').hidden = !!me.emailVerified;
      return true;
    }
    async function terms() {
      const r = await S.call('/terms');
      const metaLine = document.getElementById('terms-meta');
      const text = document.getElementById('terms-text');
      const accept = document.getElementById('terms-accept');
      const tag = document.getElementById('terms-tag');
      if (r.status !== 200) return void (metaLine.textContent = L.termsNone);
      const current = r.data;
      const date = new Date(current.publishedAt).toLocaleDateString(T.locale, { dateStyle: 'long' });
      metaLine.textContent = fill(L.termsPub, { date }) + ' · ' + current.version;
      text.textContent = current.text;
      text.hidden = false;
      const done = me && me.termsAccepted === current.version;
      tag.textContent = fill(L.termsDone, { version: current.version });
      tag.hidden = !done;
      accept.hidden = done;
      accept.textContent = fill(L.termsAccept, { version: current.version });
      accept.onclick = () =>
        busy(accept, async () => {
          hide();
          const made = await command('/accounts/me/terms/accept', { body: { version: current.version }, auth });
          if (!made) return;
          show('ok', T.termsAccepted);
          await refresh();
          await terms();
        });
    }
    // The assistants acting for the account (ADR 104): what each was allowed, and a way to take it back.
    async function agents() {
      const box = document.getElementById('agents');
      const r = await S.call('/accounts/me/agents', { auth });
      if (r.status !== 200) return void (box.innerHTML = `<p class="muted">${T.network}</p>`);
      if (!r.data.length) return void (box.innerHTML = `<p class="muted">${L.agentsNone}</p>`);
      const day = iso => (iso ? new Date(iso).toLocaleDateString(T.locale, { dateStyle: 'medium' }) : '—');
      box.innerHTML = '';
      for (const a of r.data) {
        const row = document.createElement('div');
        row.className = 'agent-row';
        const granted = a.status === 'granted';
        const scopes = a.scopes.map(x => L.scopeNames[x] || x).join(', ');
        row.innerHTML = `<div><strong></strong><p class="muted small"></p><p class="small"></p></div>`;
        row.querySelector('strong').textContent = a.clientName || a.clientId;
        row.querySelector('.muted').textContent = granted
          ? fill(L.agentGranted, { granted: day(a.grantedAt), used: day(a.lastUsedAt) })
          : L.agentRevoked;
        row.querySelector('p.small:not(.muted)').textContent = scopes;
        if (granted) {
          const b = document.createElement('button');
          b.className = 'pill-btn';
          b.type = 'button';
          b.textContent = L.revoke;
          b.onclick = () =>
            busy(b, async () => {
              hide();
              if (await command(`/accounts/me/agents/${encodeURIComponent(a.id)}/revoke`, { body: {}, auth })) {
                show('ok', L.revoked);
                await agents();
              }
            });
          row.appendChild(b);
        }
        box.appendChild(row);
      }
    }
    if (!(await refresh())) return;
    await terms();
    await agents();

    // The account's data as one JSON file (ADR 51), saved by the browser.
    document.getElementById('export').addEventListener('click', e =>
      busy(e.currentTarget, async () => {
        hide();
        const r = await S.call('/accounts/me/export', { auth });
        if (r.status !== 200) return show('error', reason(r.data && r.data.error));
        const url = URL.createObjectURL(new Blob([JSON.stringify(r.data, null, 2)], { type: 'application/json' }));
        const link = Object.assign(document.createElement('a'), { href: url, download: L.exportName });
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      }),
    );

    // Closing the account (ADR 52): refused while a stay is to come; once closed, the token no longer signs in.
    document.getElementById('close').addEventListener('click', e => {
      if (!confirm(L.closeConfirm)) return;
      busy(e.currentTarget, async () => {
        hide();
        if (await command('/accounts/me/close', { body: {}, auth })) {
          S.token.clear();
          show('ok', L.closed);
          setTimeout(() => (location.href = '../' + S.keep), 2000);
        }
      });
    });
    document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));

    document.getElementById('form-language').addEventListener('submit', e => {
      e.preventDefault();
      hide();
      busy(e.target.querySelector('button'), async () => {
        const language = document.getElementById('language').value;
        const made = await command('/accounts/me/language', { method: 'PUT', body: { language }, auth });
        if (made) {
          show('ok', T.saved);
          await refresh();
        }
      });
    });
    document.getElementById('ver-send').addEventListener('click', e => {
      hide();
      busy(e.currentTarget, async () => {
        const made = await command('/accounts/me/email/verify-request', { body: {}, auth });
        if (made) {
          show('ok', T.codeSent);
          document.getElementById('code').focus();
        }
      });
    });
    document.getElementById('form-verify').addEventListener('submit', e => {
      e.preventDefault();
      hide();
      busy(e.target.querySelector('button'), async () => {
        const code = document.getElementById('code').value.trim();
        const made = await command('/accounts/me/email/verify', { body: { code }, auth });
        if (made) {
          show('ok', T.verified);
          await refresh();
        }
      });
    });
  }
})();
