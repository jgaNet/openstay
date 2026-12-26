// The front end's client of the Akoste API, shared by the account and booking pages: on another origin, with a
// bearer token, never a cookie (FastifyApplication.ts, CORS for WEB_ORIGINS). The API's address comes from
// <meta name="akoste-api">, or from ?api= for a local try (only on a page served from this machine, and only an http(s)
// address: anywhere else the parameter is ignored, so that a link cannot send the token or a password elsewhere); with
// neither the pages say pre-launch and send nothing.
// A command is accepted at once (202) and followed at /operations/{id} by the account that made it; a refusal is
// the name of the rule, which each page translates.
window.Akoste = (() => {
  // What a browser kept under the site's former name (openstay.*) is taken up under Akoste's, once, so that no one
  // is signed out by the rename (the same lines open api.js and nav.js, whichever a page loads first).
  for (const area of ['localStorage', 'sessionStorage']) {
    try {
      const kept = window[area];
      for (const key of Object.keys(kept).filter(k => k.startsWith('openstay.'))) {
        const now = `akoste.${key.slice('openstay.'.length)}`;
        if (kept.getItem(now) === null) kept.setItem(now, kept.getItem(key));
        kept.removeItem(key);
      }
    } catch {
      /* a private window keeps nothing to take up */
    }
  }
  const params = new URLSearchParams(location.search);
  // A page served from this machine (local development, the browser tests): the only place ?api= is heard.
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  /** The address `value` names, when the page may go to it: https, or http on a local page; null otherwise. */
  const followable = value => {
    if (typeof value !== 'string' || !value) return null;
    try {
      const url = new URL(value, location.href);
      return url.protocol === 'https:' || (local && url.protocol === 'http:') ? url.href : null;
    } catch {
      return null;
    }
  };
  const override = local && followable(params.get('api')) ? params.get('api') : '';
  const meta = document.querySelector('meta[name="akoste-api"]');
  const api = (override || (meta && meta.content) || '').replace(/\/$/, '');
  const keep = override ? '?api=' + encodeURIComponent(override) : '';
  /** The page's own query, as a link to another page carries it on: without an ?api= this page does not hear. */
  const search = (() => {
    if (override || !params.has('api')) return location.search;
    const rest = new URLSearchParams(params);
    rest.delete('api');
    return rest.size ? '?' + rest : '';
  })();
  // No API yet, but the examples: the reads are answered from them, so that the pages show the pre-launch site.
  const demo = !api && !!window.AKOSTE_EXAMPLES;
  const TOKEN = 'akoste.token';
  const token = {
    get: () => {
      try {
        return localStorage.getItem(TOKEN);
      } catch {
        return null;
      }
    },
    set: v => {
      // Another account, or an administrator acting as one: what the one before kept for offline goes.
      if (v !== token.get()) offline.clear();
      try {
        localStorage.setItem(TOKEN, v);
      } catch {
        /* a private window keeps nothing; the page still works for this visit */
      }
    },
    clear: () => {
      offline.clear();
      // Signed out, the app's icon no longer counts what is new for the account.
      appBadge(0);
      try {
        localStorage.removeItem(TOKEN);
      } catch {
        /* nothing to clear */
      }
    },
  };

  async function call(path, { method = 'GET', body, auth, raw, language } = {}) {
    if (demo) return window.AKOSTE_EXAMPLES.answer(path, method);
    // A path of the API, never an address: what is appended to `api` cannot name another host (the token goes there only).
    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//'))
      throw new Error('Not a path of the API');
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
    // The administrator's session as an account ended (stopped elsewhere, or its hour passed): their own token again.
    if (response.status === 401 && data && data.error === 'ActingSessionEnded') acting.restore();
    return { status: response.status, data };
  }

  // An administrator acting as an account (ADR 125): the session's token is the one every page uses, the administrator's own
  // kept aside; a banner says so on every page, until when, with a way to stop. Stopping, or the hour passing, gives the
  // administrator's own token back.
  const ACTING = 'akoste.acting';
  const ADMIN_TOKEN = 'akoste.adminToken';
  const kept = {
    get: key => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set: (key, value) => {
      try {
        localStorage.setItem(key, value);
      } catch {
        /* a private window keeps nothing */
      }
    },
    remove: key => {
      try {
        localStorage.removeItem(key);
      } catch {
        /* nothing to remove */
      }
    },
  };
  const acting = {
    get() {
      try {
        const session = JSON.parse(kept.get(ACTING) || 'null');
        return session && session.token === token.get() ? session : null;
      } catch {
        return null;
      }
    },
    start(session, adminToken) {
      kept.set(ADMIN_TOKEN, adminToken);
      kept.set(ACTING, JSON.stringify(session));
      token.set(session.token);
    },
    restore() {
      const admin = kept.get(ADMIN_TOKEN);
      kept.remove(ACTING);
      kept.remove(ADMIN_TOKEN);
      if (admin) token.set(admin);
    },
    async stop() {
      const session = acting.get();
      const admin = kept.get(ADMIN_TOKEN);
      if (session && admin)
        await call('/admin/acting/' + encodeURIComponent(session.id) + '/end', { method: 'POST', auth: admin }).catch(
          () => null,
        );
      acting.restore();
    },
  };
  function actingBanner() {
    const session = acting.get();
    if (!session) return;
    if (new Date(session.endsAt) <= new Date()) return acting.restore();
    const en = (document.documentElement.lang || 'fr').startsWith('en');
    const until = new Date(session.endsAt).toLocaleTimeString(en ? 'en-GB' : 'fr-FR', { timeStyle: 'short' });
    const bar = document.createElement('div');
    bar.className = 'acting-bar';
    bar.setAttribute('role', 'status');
    bar.innerHTML = `<span>${en ? 'You are acting as' : 'Vous agissez en tant que'} <b>${esc(session.email || session.accountId)}</b> ${en ? 'until' : "jusqu'à"} ${until}</span><button type="button">${en ? 'Stop' : 'Arrêter'}</button>`;
    bar.querySelector('button').addEventListener('click', async () => {
      await acting.stop();
      location.reload();
    });
    document.body.prepend(bar);
    // The hour ends while the page is open: the banner goes, and the administrator is themselves again.
    setTimeout(
      () => {
        acting.restore();
        location.reload();
      },
      new Date(session.endsAt) - new Date(),
    );
  }
  // What a page read from the API while online, kept on this device to be shown offline (ADR 131): my bookings, the listings
  // they are for, and the arrival instructions of a paid stay. It is the account's own and goes with it: signing out, another
  // account signing in or an administrator starting or stopping acting as an account clears it, and nothing is kept while an
  // administrator acts as one.
  const OFFLINE = 'akoste.offline.';
  const offline = {
    save(path, data) {
      if (acting.get()) return;
      kept.set(OFFLINE + path, JSON.stringify({ at: new Date().toISOString(), data }));
    },
    read(path) {
      try {
        return JSON.parse(kept.get(OFFLINE + path) || 'null');
      } catch {
        return null;
      }
    },
    forget: path => kept.remove(OFFLINE + path),
    clear() {
      try {
        for (const key of Object.keys(localStorage)) if (key.startsWith(OFFLINE)) localStorage.removeItem(key);
      } catch {
        /* nothing kept */
      }
    },
  };
  // A read whose answer is kept for offline: online, as `call`, and the answer kept (or forgotten, once the API says it is gone
  // or no longer the caller's); without a network, the copy kept, as { status: 200, data, offline: <when it was read> }.
  async function callKept(path, options = {}) {
    if (demo) return call(path, options);
    let answer;
    try {
      answer = await call(path, options);
    } catch (error) {
      const copy = offline.read(path);
      if (copy) return { status: 200, data: copy.data, offline: copy.at };
      throw error;
    }
    if (answer.status === 200) offline.save(path, answer.data);
    else if (answer.status === 403 || answer.status === 404) offline.forget(path);
    return answer;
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
    // A button at work shows it: disabled, a turning wheel beside "One moment…", aria-busy for a screen reader.
    const busy = async (button, work) => {
      const label = button.textContent;
      button.disabled = true;
      button.classList.add('is-busy');
      button.setAttribute('aria-busy', 'true');
      button.textContent = T.working;
      button.prepend(wheel());
      try {
        await work();
      } catch {
        show('error', T.network);
      } finally {
        button.disabled = false;
        button.classList.remove('is-busy');
        button.removeAttribute('aria-busy');
        button.textContent = label;
      }
    };
    return { show, hide, reason, command, busy, signedOut };
  }

  const money = (cents, currency, locale) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency: currency || 'EUR' }).format((cents || 0) / 100);
  // A price line's label, as the API answers it (in English), in the reader's language; a label it does not know is shown as is.
  const LINE_LABELS = {
    fr: {
      Nights: 'Nuits',
      'Cleaning fee': 'Frais de ménage',
      'Tourist tax': 'Taxe de séjour',
      'Platform share': 'Part de la plateforme',
      'Extra guests': 'Voyageurs supplémentaires',
      'Weekly discount': 'Réduction à la semaine',
      'Monthly discount': 'Réduction au mois',
      'Last-minute discount': 'Réduction de dernière minute',
      'Promotion code': 'Code promotionnel',
    },
  };
  // The assistants whose own home a page sends the person back to, by the name the client gave when it connected: only these
  // addresses are ever linked, never one a client says, so a client naming itself after one only sends the person to that
  // assistant's own home.
  const ASSISTANTS = [
    { match: /chatgpt|openai/i, name: 'ChatGPT', home: 'https://chatgpt.com/' },
    { match: /claude|anthropic/i, name: 'Claude', home: 'https://claude.ai/' },
  ];
  const assistantOf = name => ASSISTANTS.find(x => x.match.test(name || '')) || null;
  // An approved payment leaves for the provider's page and comes back to the bookings page: the assistant that asked for it is
  // kept in the tab for that booking, so that the person is sent back to it once they have paid.
  const RETURN_TO = 'akoste.returnTo';
  const returnTo = {
    keep(booking, client) {
      try {
        sessionStorage.setItem(RETURN_TO, JSON.stringify({ booking, client: client || null }));
      } catch {
        /* no storage: the person goes back on their own */
      }
    },
    /** The assistant to go back to after paying for `booking`, once: null when none was kept for it. */
    take(booking) {
      try {
        const kept = JSON.parse(sessionStorage.getItem(RETURN_TO) || 'null');
        if (!kept || !booking || kept.booking !== booking) return null;
        sessionStorage.removeItem(RETURN_TO);
        return { client: typeof kept.client === 'string' ? kept.client : null };
      } catch {
        return null;
      }
    },
  };
  const lineLabel = (label, locale) => (LINE_LABELS[String(locale || '').slice(0, 2)] || {})[label] || label;
  const day = (iso, locale) =>
    new Date(iso + (iso.length === 10 ? 'T00:00:00' : '')).toLocaleDateString(locale, { dateStyle: 'long' });
  const when = (iso, locale) => new Date(iso).toLocaleString(locale, { dateStyle: 'long', timeStyle: 'short' });
  // A day written in figures: French writes it day, month, year, « 18/12/2026 », whatever the browser's own language (ADR 185).
  // `iso` is a calendar day (YYYY-MM-DD) or an instant, read on this device's calendar. English keeps `options`, its own short words.
  const figures = (iso, locale, options = { day: 'numeric', month: 'short', year: 'numeric' }) => {
    if (!iso) return '';
    const date = iso.length === 10 ? new Date(iso + 'T00:00:00Z') : new Date(iso);
    const utc = iso.length === 10 ? { timeZone: 'UTC' } : {};
    return String(locale || '').startsWith('fr')
      ? new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', ...utc }).format(date)
      : new Intl.DateTimeFormat(locale, { ...options, ...utc }).format(date);
  };
  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  // The messages link of a page's bar carries how many messages are unread (GET /conversations/unread), and for an
  // administrator what no administrator has read of the team's conversations (GET /team-conversations); the notifications
  // link (the bell) how many notifications are new (GET /accounts/me/notifications). Both are read again when a page marks
  // something read. The installed app's icon carries the two together (the Badging API), and the service worker is told the
  // number, so that a push received later adds to it.
  // A link named by its own label (the bell, an icon alone) says the count in that label, the number it shows included, so that
  // what is read out holds what is seen (WCAG 2.5.3); a link named by its text keeps the count on the badge.
  const countBadge = (links, total, en) =>
    links.forEach(link => {
      link.querySelector('.count-badge')?.remove();
      const named = link.dataset.label ?? link.getAttribute('aria-label');
      if (named !== null) {
        link.dataset.label = named;
        link.setAttribute('aria-label', named);
      }
      if (!total) return;
      const shown = total > 99 ? '99+' : String(total);
      const unread = en ? `${shown} unread` : `${shown} non lus`;
      const badge = document.createElement('span');
      badge.className = 'count-badge';
      badge.textContent = shown;
      if (named !== null) {
        link.setAttribute('aria-label', `${named}, ${unread}`);
        badge.setAttribute('aria-hidden', 'true');
      } else badge.setAttribute('aria-label', unread);
      link.appendChild(badge);
    });

  async function unreadBadge() {
    const auth = token.get();
    if (!auth || !api) return;
    const [conversations, notifications] = await Promise.all([
      call('/conversations/unread', { auth }).catch(() => ({ status: 0 })),
      call('/accounts/me/notifications', { auth }).catch(() => ({ status: 0 })),
    ]);
    let messages = conversations.status === 200 && conversations.data ? conversations.data.total : 0;
    // An administrator's badge also counts what accounts wrote to the team that no administrator has read (ADR 153).
    if (document.documentElement.classList.contains('is-admin')) {
      const team = await call('/team-conversations', { auth }).catch(() => ({ status: 0 }));
      if (team.status === 200 && Array.isArray(team.data))
        messages += team.data.reduce((sum, each) => sum + (each.unread || 0), 0);
    }
    const notices = notifications.status === 200 && notifications.data ? notifications.data.unread || 0 : 0;
    const en = (document.documentElement.lang || 'fr').startsWith('en');
    countBadge(document.querySelectorAll('a[data-unread]'), messages, en);
    countBadge(document.querySelectorAll('a[data-notices]'), notices, en);
    if (conversations.status === 200 || notifications.status === 200) appBadge(messages + notices);
  }

  /** The number on the installed app's icon, where the browser shows one, and the service worker's copy of it. */
  function appBadge(total) {
    if ('setAppBadge' in navigator)
      (total > 0 ? navigator.setAppBadge(total) : navigator.clearAppBadge()).catch(() => null);
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller)
      navigator.serviceWorker.controller.postMessage({ badge: total });
  }
  window.addEventListener('akoste:unread-changed', unreadBadge);

  // The site is an installable app (ADR 129): its service worker, at the site's root beside this file, receives the pushes,
  // opens the page a tap names, and keeps the site's own pages and files for offline (ADR 131).
  const root = new URL('.', document.currentScript ? document.currentScript.src : location.href);
  const worker = () =>
    'serviceWorker' in navigator
      ? navigator.serviceWorker.register(new URL('sw.js', root).href, { scope: root.pathname })
      : Promise.resolve(null);
  if ('serviceWorker' in navigator && !demo) worker().catch(() => null);

  // The wheel a page shows while it waits: on a button at work, beside a message that says what is awaited.
  const wheel = () => {
    const el = document.createElement('span');
    el.className = 'spinner';
    el.setAttribute('aria-hidden', 'true');
    return el;
  };
  /** A message of the page that says what it waits for, with the wheel: `text` is HTML the caller escaped. */
  const waiting = (text, extra = '') =>
    `<p class="alert notice waiting${extra ? ' ' + extra : ''}" role="status"><span class="spinner" aria-hidden="true"></span>${text}</p>`;
  // A link marked data-leaves goes to another site (the payment provider, the assistant), which can take a moment to
  // load: once followed in this tab, it shows the wheel until the page is left. Back to this page (the browser's own
  // cache), it is as it was.
  document.addEventListener('click', e => {
    const a = e.target instanceof Element && e.target.closest('a[data-leaves]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.target && a.target !== '_self') return;
    if (a.classList.contains('is-busy')) return;
    a.classList.add('is-busy');
    a.setAttribute('aria-busy', 'true');
    a.prepend(wheel());
  });
  window.addEventListener('pageshow', () => {
    for (const a of document.querySelectorAll('a[data-leaves].is-busy')) {
      a.classList.remove('is-busy');
      a.removeAttribute('aria-busy');
      a.querySelector(':scope > .spinner')?.remove();
    }
  });

  // French writes a day it asks for in figures, « 18/12/2026 », whatever the browser's own language (ADR 185): a browser's date
  // field writes it in that browser's language (12/18/2026 in an English one). On a French page, each date field becomes a text
  // field in figures — there or added later — whose `value` stays the calendar day (YYYY-MM-DD) every page reads and writes, as
  // the form's data does; a typed day is held to the field's min and max, and a button opens the browser's own calendar.
  const NATIVE_VALUE = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const DATE_WORDS = {
    format: 'Date au format JJ/MM/AAAA',
    min: 'Date à partir du {d}',
    max: 'Date jusqu’au {d}',
    pick: 'Choisir dans le calendrier',
  };
  /** The calendar day a typed text names: « 18/12/2026 », « 18-12-2026 », « 18.12.2026 », « 18122026 », or 2026-12-18; else null. */
  const dayOf = text => {
    const t = String(text ?? '').trim();
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
    const fr = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4})$/.exec(t) || /^(\d{2})(\d{2})(\d{4})$/.exec(t);
    const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : fr ? [fr[3], fr[2], fr[1]] : [];
    if (!y) return null;
    const day = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    const date = new Date(day + 'T00:00:00Z');
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day ? day : null;
  };
  const inFrench = day => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
  const CALENDAR =
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"' +
    ' stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';

  function inFigures(input) {
    if (input.dataset.figures) return;
    input.dataset.figures = 'yes';
    const typed = () => NATIVE_VALUE.get.call(input);
    const check = () => {
      const text = typed().trim();
      const day = dayOf(text);
      input.setCustomValidity(
        text && !day
          ? DATE_WORDS.format
          : day && input.min && day < input.min
            ? DATE_WORDS.min.replace('{d}', inFrench(input.min))
            : day && input.max && day > input.max
              ? DATE_WORDS.max.replace('{d}', inFrench(input.max))
              : '',
      );
    };
    const initial = typed();
    input.type = 'text';
    input.inputMode = 'numeric';
    input.autocomplete = 'off';
    input.maxLength = 10;
    if (!input.placeholder) input.placeholder = 'JJ/MM/AAAA';
    Object.defineProperty(input, 'value', {
      configurable: true,
      get: () => dayOf(typed()) || '',
      set: value => {
        const day = dayOf(value);
        NATIVE_VALUE.set.call(input, day ? inFrench(day) : String(value ?? ''));
        check();
      },
    });
    input.value = initial;
    // A day written another way (« 1/2/2027 », pasted as 2027-02-01) is written in figures once it is whole, or the field left.
    const settle = () => {
      const day = dayOf(typed());
      if (day) NATIVE_VALUE.set.call(input, inFrench(day));
      check();
    };
    // Typed in figures, the slashes come by themselves: « 12 » becomes « 12/ », « 120 » « 12/0 », a slash typed after one is
    // not doubled. A day pasted, or a change in the middle of the field, is left as written.
    const slashes = event => {
      const text = typed();
      if (event.inputType !== 'insertText' || input.selectionStart !== text.length || !/^[\d/]*$/.test(text)) return;
      let next = text
        .replace(/\/\/$/, '/')
        .replace(/^(\d{2})(\d)/, '$1/$2')
        .replace(/^(\d{2}\/\d{2})(\d)/, '$1/$2');
      if (event.data !== '/' && /^(\d{2}|\d{2}\/\d{2})$/.test(next)) next += '/';
      if (next !== text) NATIVE_VALUE.set.call(input, next.slice(0, 10));
    };
    input.addEventListener('input', event => {
      slashes(event);
      return /^\d{4}-\d{2}-\d{2}$/.test(typed().trim()) ? settle() : check();
    });
    input.addEventListener('change', settle);
    input.addEventListener('blur', settle);
    input.form?.addEventListener('formdata', event => {
      if (input.name && !input.disabled) event.formData.set(input.name, input.value);
    });
    input.form?.addEventListener('reset', () => setTimeout(() => (input.value = input.getAttribute('value') || '')));

    if (typeof HTMLInputElement.prototype.showPicker !== 'function') return;
    // The browser's calendar opens from a date field of its own, unseen, beside the button; the day picked is written here.
    const wrap = document.createElement('span');
    wrap.className = 'date-figures';
    Object.assign(wrap.style, { position: 'relative', display: 'block' });
    const picker = document.createElement('input');
    picker.dataset.figures = 'picker';
    picker.type = 'date';
    picker.tabIndex = -1;
    picker.setAttribute('aria-hidden', 'true');
    Object.assign(picker.style, {
      position: 'absolute',
      left: '0',
      bottom: '0',
      width: '1px',
      height: '1px',
      opacity: '0',
      pointerEvents: 'none',
      border: '0',
      padding: '0',
    });
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'date-pick';
    button.title = DATE_WORDS.pick;
    button.setAttribute('aria-label', DATE_WORDS.pick);
    button.innerHTML = CALENDAR;
    Object.assign(button.style, {
      position: 'absolute',
      right: '0.4rem',
      top: '50%',
      transform: 'translateY(-50%)',
      background: 'none',
      border: '0',
      padding: '0.2rem',
      cursor: 'pointer',
      color: 'inherit',
      lineHeight: '0',
    });
    input.style.paddingRight = '2.2rem';
    button.addEventListener('click', () => {
      picker.min = input.min;
      picker.max = input.max;
      NATIVE_VALUE.set.call(picker, input.value);
      try {
        picker.showPicker();
      } catch {
        input.focus();
      }
    });
    picker.addEventListener('change', () => {
      input.value = NATIVE_VALUE.get.call(picker);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    input.replaceWith(wrap);
    wrap.append(input, button, picker);
  }
  const dateFieldsIn = node => {
    if (!(node instanceof Element)) return;
    if (node.matches('input[type="date"]')) inFigures(node);
    node.querySelectorAll('input[type="date"]').forEach(inFigures);
  };
  const dateFields = () => {
    if (!document.documentElement.lang.startsWith('fr')) return;
    dateFieldsIn(document.body);
    new MutationObserver(changes => changes.forEach(change => change.addedNodes.forEach(dateFieldsIn))).observe(
      document.body,
      { childList: true, subtree: true },
    );
  };

  const start = () => {
    dateFields();
    actingBanner();
    unreadBadge();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  return {
    api,
    demo,
    keep,
    search,
    override,
    local,
    followable,
    token,
    call,
    callKept,
    offline,
    settled,
    page,
    money,
    lineLabel,
    assistantOf,
    returnTo,
    waiting,
    day,
    when,
    figures,
    esc,
    params,
    acting,
    worker,
    root,
  };
})();
