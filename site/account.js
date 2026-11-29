// The account pages talk to the OpenStay API as any front end does: on another origin, with a bearer token, never
// a cookie (FastifyApplication.ts, CORS for WEB_ORIGINS). The API's address comes from <meta name="openstay-api">,
// or from ?api= for a local try; with neither, the page says it is pre-launch and sends nothing.
// A command is accepted at once (202) and followed at /operations/{id}; a refusal is the name of the rule.
(() => {
  const T = window.OPENSTAY_UI;
  const page = document.body.dataset.page;
  const params = new URLSearchParams(location.search);
  const meta = document.querySelector('meta[name="openstay-api"]');
  const api = (params.get('api') || (meta && meta.content) || '').replace(/\/$/, '');
  const keep = params.get('api') ? '?api=' + encodeURIComponent(params.get('api')) : '';
  const alertBox = document.getElementById('alert');
  const TOKEN = 'openstay.token';

  const show = (kind, html) => {
    alertBox.className = 'alert ' + kind;
    alertBox.innerHTML = html;
    alertBox.hidden = false;
    alertBox.focus?.();
  };
  const hide = () => {
    alertBox.hidden = true;
  };
  const token = {
    get: () => {
      try {
        return localStorage.getItem(TOKEN);
      } catch {
        return null;
      }
    },
    set: v => {
      try {
        localStorage.setItem(TOKEN, v);
      } catch {
        /* a private window keeps nothing; the page still works for this visit */
      }
    },
    clear: () => {
      try {
        localStorage.removeItem(TOKEN);
      } catch {
        /* nothing to clear */
      }
    },
  };
  const reason = name => T.errors[name] || T.errors.unknown.replace('{name}', name || '?');
  const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');

  async function call(path, { method = 'GET', body, auth } = {}) {
    const headers = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (auth) headers.authorization = 'Bearer ' + auth;
    const response = await fetch(api + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
      /* no body, or not JSON */
    }
    return { status: response.status, data };
  }
  // An operation is followed by the account that made it, so the token goes with the read.
  async function settled(operationId, auth, deadlineMs = 15000) {
    const until = Date.now() + deadlineMs;
    while (Date.now() < until) {
      const { data } = await call('/operations/' + operationId, { auth });
      if (data && data.status && data.status !== 'PENDING' && data.status !== 'SENT') return data;
      await new Promise(r => setTimeout(r, 300));
    }
    return { status: 'PENDING' };
  }
  // A command: posted, accepted at once, followed to its end; answers the outcome or shows why it was refused.
  async function command(path, { method = 'POST', body, auth }) {
    const accepted = await call(path, { method, body, auth });
    if (accepted.status === 401) {
      token.clear();
      location.href = (page === 'account' ? '../login/' : '') + keep;
      return null;
    }
    if (accepted.status !== 202) {
      show('error', accepted.status === 400 ? T.badShape : reason(accepted.data && accepted.data.error));
      return null;
    }
    const outcome = await settled(accepted.data.operationId, auth);
    if (outcome.status === 'PENDING') {
      show('notice', T.stillPending);
      return null;
    }
    if (outcome.status !== 'SUCCESS') {
      show('error', reason(outcome.error));
      return null;
    }
    return outcome;
  }
  const busy = async (button, work) => {
    const label = button.textContent;
    button.disabled = true;
    button.textContent = T.working;
    try {
      await work();
    } catch {
      show('error', T.network);
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  };

  // Pre-launch: no API to talk to.
  if (!api) {
    show('notice', T.prelaunch);
    document.querySelectorAll('button[type=submit], #ver-send, #terms-accept').forEach(b => (b.disabled = true));
    return;
  }
  document.getElementById('signout')?.addEventListener('click', () => {
    token.clear();
    location.href = (page === 'account' ? '../' : '../') + keep;
  });
  document.querySelectorAll('.pw button').forEach(b =>
    b.addEventListener('click', () => {
      const input = b.parentElement.querySelector('input');
      const shown = input.type === 'text';
      input.type = shown ? 'password' : 'text';
      b.textContent = shown ? T.show : T.hide;
    }),
  );

  if (page === 'account') return accountPage();
  return authPage();

  // ---- sign-up and sign-in -------------------------------------------------------------------------------------
  function authPage() {
    const form = document.getElementById('form');
    const submit = document.getElementById('submit');
    const signed = document.getElementById('signed');
    const toAccount = () => {
      location.href = '../account/' + keep;
    };
    const existing = token.get();
    if (existing)
      call('/accounts/me', { auth: existing }).then(me => {
        if (me.status === 200) {
          form.hidden = true;
          signed.hidden = false;
          signed.querySelector('.who').textContent = me.data.email;
          signed.querySelector('.roles-line').textContent = T.rolesLine(me.data.roles || []);
        } else token.clear();
      });
    const role = params.get('role');
    if (role) form.querySelectorAll('input[name=roles]').forEach(c => c.value === role && (c.checked = true));

    form.addEventListener('submit', e => {
      e.preventDefault();
      hide();
      busy(submit, async () => {
        const email = form.elements.email.value.trim();
        const password = form.elements.password.value;
        if (page === 'signup') {
          const roles = [...form.querySelectorAll('input[name=roles]:checked')].map(c => c.value);
          if (!roles.length) return show('error', T.errors.InvalidRoles);
          if (form.elements.confirm && form.elements.confirm.value !== password) return show('error', T.mismatch);
          const made = await command('/accounts', {
            body: { email, password, roles, language: document.documentElement.lang },
          });
          if (!made) return;
          const login = await call('/accounts/login', { method: 'POST', body: { email, password } });
          if (login.status === 200 && login.data && login.data.token) {
            token.set(login.data.token);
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
        const login = await call('/accounts/login', { method: 'POST', body });
        if (login.status === 200 && login.data && login.data.token) {
          token.set(login.data.token);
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
    const auth = token.get();
    if (!auth) {
      location.href = '../login/' + keep;
      return;
    }
    const L = T.labels;
    let me;
    async function refresh() {
      const r = await call('/accounts/me', { auth });
      if (r.status !== 200) {
        token.clear();
        location.href = '../login/' + keep;
        return false;
      }
      me = r.data;
      document.getElementById('me-email').textContent = me.email;
      document.getElementById('me-roles').textContent = (me.roles || []).map(x => T.roleNames[x] || x).join(', ');
      const select = document.getElementById('language');
      if (me.language && [...select.options].some(o => o.value === me.language)) select.value = me.language;
      document.getElementById('ver-tag').hidden = !me.emailVerified;
      document.getElementById('ver-todo').hidden = !!me.emailVerified;
      return true;
    }
    async function terms() {
      const r = await call('/terms');
      const metaLine = document.getElementById('terms-meta');
      const text = document.getElementById('terms-text');
      const accept = document.getElementById('terms-accept');
      const tag = document.getElementById('terms-tag');
      if (r.status !== 200) {
        metaLine.textContent = L.termsNone;
        return;
      }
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
    if (!(await refresh())) return;
    await terms();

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
