// The account pages talk to the OpenStay API as any front end does: on another origin, with a bearer token, never
// a cookie (FastifyApplication.ts, CORS for WEB_ORIGINS). The API's address comes from <meta name="openstay-api">,
// or from ?api= for a local try; with neither, the page says it is pre-launch and sends nothing.
// A sign-up is accepted at once (202) and followed at /operations/{id}; a refusal is the name of the rule.
(() => {
  const T = window.OPENSTAY_UI;
  const page = document.body.dataset.page;
  const meta = document.querySelector('meta[name="openstay-api"]');
  const fromQuery = new URLSearchParams(location.search).get('api');
  const api = (fromQuery || (meta && meta.content) || '').replace(/\/$/, '');
  const alertBox = document.getElementById('alert');
  const form = document.getElementById('form');
  const submit = document.getElementById('submit');
  const signed = document.getElementById('signed');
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
      } catch {}
    },
    clear: () => {
      try {
        localStorage.removeItem(TOKEN);
      } catch {}
    },
  };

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
    } catch {}
    return { status: response.status, data };
  }
  async function settled(operationId, deadlineMs = 15000) {
    const until = Date.now() + deadlineMs;
    while (Date.now() < until) {
      const { data } = await call('/operations/' + operationId);
      if (data && data.status && data.status !== 'PENDING' && data.status !== 'SENT') return data;
      await new Promise(r => setTimeout(r, 300));
    }
    return { status: 'PENDING' };
  }
  const reason = name => T.errors[name] || T.errors.unknown.replace('{name}', name || '?');

  async function showSignedIn(tk) {
    const me = await call('/accounts/me', { auth: tk });
    if (me.status !== 200) {
      token.clear();
      return false;
    }
    form.hidden = true;
    signed.hidden = false;
    signed.querySelector('.who').textContent = me.data.email;
    signed.querySelector('.roles-line').textContent = T.rolesLine(me.data.roles || []);
    return true;
  }

  // Pre-launch: no API to talk to.
  if (!api) {
    show('notice', T.prelaunch);
    submit.disabled = true;
    return;
  }

  // Already signed in on this browser: say so instead of asking again.
  const existing = token.get();
  if (existing) showSignedIn(existing);
  document.getElementById('signout')?.addEventListener('click', () => {
    token.clear();
    signed.hidden = true;
    form.hidden = false;
    hide();
  });

  // Show / hide the password.
  document.querySelectorAll('.pw button').forEach(b =>
    b.addEventListener('click', () => {
      const input = b.parentElement.querySelector('input');
      const shown = input.type === 'text';
      input.type = shown ? 'password' : 'text';
      b.textContent = shown ? T.show : T.hide;
    }),
  );

  // ?role=host preselects the host role on the sign-up page.
  const role = new URLSearchParams(location.search).get('role');
  if (role && form.elements['roles'])
    [...form.querySelectorAll('input[name=roles]')].forEach(c => {
      if (c.value === role) c.checked = true;
    });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    hide();
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    submit.disabled = true;
    const label = submit.textContent;
    submit.textContent = T.working;
    try {
      if (page === 'signup') {
        const roles = [...form.querySelectorAll('input[name=roles]:checked')].map(c => c.value);
        if (!roles.length) {
          show('error', T.errors.InvalidRoles);
          return;
        }
        if (form.elements.confirm && form.elements.confirm.value !== password) {
          show('error', T.mismatch);
          return;
        }
        const accepted = await call('/accounts', {
          method: 'POST',
          body: { email, password, roles, language: document.documentElement.lang },
        });
        if (accepted.status !== 202) {
          show('error', accepted.status === 400 ? T.badShape : reason(accepted.data && accepted.data.error));
          return;
        }
        const outcome = await settled(accepted.data.operationId);
        if (outcome.status === 'PENDING') {
          show('notice', T.stillPending);
          return;
        }
        if (outcome.status !== 'SUCCESS') {
          show('error', reason(outcome.error));
          return;
        }
        const login = await call('/accounts/login', { method: 'POST', body: { email, password } });
        if (login.status === 200 && login.data && login.data.token) {
          token.set(login.data.token);
          show('ok', T.created);
          await showSignedIn(login.data.token);
        } else show('ok', T.createdSignIn);
      } else {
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
          await showSignedIn(login.data.token);
          return;
        }
        if (login.status === 401 && login.data && login.data.twoFactorRequired) {
          document.getElementById('twofactor').hidden = false;
          form.elements.code.focus();
          show('notice', T.needCode);
          return;
        }
        if (login.status === 401) {
          show('error', T.badCredentials);
          return;
        }
        if (login.status === 400) {
          show('error', T.badShape);
          return;
        }
        show('error', reason(login.data && login.data.error));
      }
    } catch {
      show('error', T.network);
    } finally {
      submit.disabled = false;
      submit.textContent = label;
    }
  });
})();
