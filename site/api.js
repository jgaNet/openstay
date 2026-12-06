// The front end's client of the OpenStay API, shared by the account and booking pages: on another origin, with a
// bearer token, never a cookie (FastifyApplication.ts, CORS for WEB_ORIGINS). The API's address comes from
// <meta name="openstay-api">, or from ?api= for a local try; with neither the pages say pre-launch and send nothing.
// A command is accepted at once (202) and followed at /operations/{id} by the account that made it; a refusal is
// the name of the rule, which each page translates.
window.OpenStay = (() => {
  const params = new URLSearchParams(location.search);
  const meta = document.querySelector('meta[name="openstay-api"]');
  const api = (params.get('api') || (meta && meta.content) || '').replace(/\/$/, '');
  const keep = params.get('api') ? '?api=' + encodeURIComponent(params.get('api')) : '';
  // No API yet, but the examples: the reads are answered from them, so that the pages show the pre-launch site.
  const demo = !api && !!window.OPENSTAY_EXAMPLES;
  const TOKEN = 'openstay.token';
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

  async function call(path, { method = 'GET', body, auth, raw, language } = {}) {
    if (demo) return window.OPENSTAY_EXAMPLES.answer(path, method);
    const headers = { accept: 'application/json' };
    if (raw) headers['content-type'] = 'application/octet-stream';
    else if (body !== undefined) headers['content-type'] = 'application/json';
    if (auth) headers.authorization = 'Bearer ' + auth;
    if (language) headers['accept-language'] = language;
    const response = await fetch(api + path, {
      method,
      headers,
      body: raw ? raw : body === undefined ? undefined : JSON.stringify(body),
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
      /* no body, or not JSON */
    }
    return { status: response.status, data };
  }
  async function settled(operationId, auth, deadlineMs = 20000) {
    const until = Date.now() + deadlineMs;
    while (Date.now() < until) {
      const { data } = await call('/operations/' + operationId, { auth });
      if (data && data.status && data.status !== 'PENDING' && data.status !== 'SENT') return data;
      await new Promise(r => setTimeout(r, 300));
    }
    return { status: 'PENDING' };
  }

  // What a page binds the client to: its texts, its alert box, where to go when the token is gone.
  function page({ T, alertBox, loginHref, onSignedOut }) {
    const show = (kind, html) => {
      alertBox.className = 'alert ' + kind;
      alertBox.innerHTML = html;
      alertBox.hidden = false;
      alertBox.focus?.();
    };
    const hide = () => {
      alertBox.hidden = true;
    };
    const reason = name => T.errors[name] || T.errors.unknown.replace('{name}', name || '?');
    const signedOut = () => {
      token.clear();
      if (onSignedOut) onSignedOut();
      else location.href = loginHref + keep;
    };
    // A refusal is shown in the alert box and answered null; with `quiet`, it is answered instead, as
    // { status: 'ERROR', error, message }, for a page that sends several commands and says what each became.
    async function command(path, { method = 'POST', body, auth, raw, quiet = false }) {
      const refuse = (kind, error, message) =>
        quiet ? { status: kind === 'notice' ? 'PENDING' : 'ERROR', error, message } : (show(kind, message), null);
      const accepted = await call(path, { method, body, auth, raw });
      if (accepted.status === 401) return (signedOut(), null);
      if (accepted.status === 200 || accepted.status === 201) return { status: 'SUCCESS', result: accepted.data };
      if (accepted.status !== 202) {
        const error = accepted.data && accepted.data.error;
        return refuse('error', error, accepted.status === 400 ? T.badShape : reason(error));
      }
      const outcome = await settled(accepted.data.operationId, auth);
      if (outcome.status === 'PENDING') return refuse('notice', null, T.stillPending);
      if (outcome.status !== 'SUCCESS') return refuse('error', outcome.error, reason(outcome.error));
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
    return { show, hide, reason, command, busy, signedOut };
  }

  const money = (cents, currency, locale) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency: currency || 'EUR' }).format((cents || 0) / 100);
  const day = (iso, locale) =>
    new Date(iso + (iso.length === 10 ? 'T00:00:00' : '')).toLocaleDateString(locale, { dateStyle: 'long' });
  const when = (iso, locale) => new Date(iso).toLocaleString(locale, { dateStyle: 'long', timeStyle: 'short' });
  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  return { api, demo, keep, token, call, settled, page, money, day, when, esc, params };
})();
