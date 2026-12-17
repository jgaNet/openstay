// My notifications: what happened to the account's stays, places, payments and account (GET /accounts/me/notifications),
// newest first, the new ones marked, each with the listing and the person it is about (ADR 168); the unread messages, which have their own inbox, on one line above that opens them
// (GET /conversations/unread). Opening the page reads what it shows: the newest notification is marked read
// (POST /accounts/me/notifications/read), and the counts on the bell, on the menu and on the app's icon are read again.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, command } = S.page({ T, alertBox, loginHref: '../login/' });
  const list = document.getElementById('list-body');
  const messagesLine = document.getElementById('messages-line');
  const esc = S.esc;
  // The site's root, where this file lives: a notification's page is written from it (`/en/host/`, `/request/#…`).
  const root = new URL('.', document.currentScript.src);

  if (!S.api) {
    show('notice', T.prelaunch);
    return;
  }
  const auth = S.token.get();
  if (!auth) {
    location.href = '../login/' + S.keep;
    return;
  }

  const ago = iso => {
    const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    const format = new Intl.RelativeTimeFormat(T.locale, { numeric: 'auto' });
    if (Math.abs(minutes) < 60) return format.format(-minutes, 'minute');
    if (Math.abs(minutes) < 60 * 24) return format.format(-Math.round(minutes / 60), 'hour');
    if (Math.abs(minutes) < 60 * 24 * 7) return format.format(-Math.round(minutes / 1440), 'day');
    return S.day(iso.slice(0, 10), T.locale);
  };
  const pageOf = url => new URL(String(url || '').replace(/^\/+/, ''), root).href;

  // What a notification is about (ADR 168): the listing's cover as a thumbnail (its initial when it has none), and
  // « title · name (role) » under its line. A notification about the account itself shows none.
  function thumb(listing) {
    const photo = listing.photo && S.followable(listing.photo);
    return photo
      ? `<img class="notice-thumb" src="${esc(photo)}" alt="" loading="lazy" decoding="async" />`
      : `<span class="notice-thumb is-empty" aria-hidden="true">${esc([...listing.title.trim()][0] || '·')}</span>`;
  }
  function about(n) {
    const parts = [];
    if (n.listing) parts.push(`<span class="notice-listing">${esc(n.listing.title)}</span>`);
    if (n.person)
      parts.push(`<span class="notice-person">${esc(T.person[n.person.role].replace('{name}', n.person.name))}</span>`);
    return parts.length ? `<span class="notice-about">${parts.join('<span aria-hidden="true"> · </span>')}</span>` : '';
  }

  function item(n) {
    const time = n.at
      ? `<time datetime="${esc(n.at)}" title="${esc(S.when(n.at, T.locale))}">${esc(ago(n.at))}</time>`
      : `<span class="notice-time">${esc(T.sending)}</span>`;
    return `<li class="notice-item${n.unread ? ' is-new' : ''}" data-kind="${esc(n.kind)}">
          <a href="${esc(pageOf(n.url))}" data-nav-keep${n.listing ? ' class="has-thumb"' : ''}>
            <span class="notice-dot" aria-hidden="true"></span>
            ${n.listing ? thumb(n.listing) : ''}
            <span class="notice-text">
              <span class="notice-title"><strong>${esc(n.title)}</strong>${n.unread ? ` <span class="pill new">${esc(T.new)}</span>` : ''}</span>
              ${about(n)}
              <span class="notice-body">${esc(n.body)}</span>
              ${time}
            </span>
          </a>
        </li>`;
  }

  async function messages() {
    const { status, data } = await S.call('/conversations/unread', { auth }).catch(() => ({ status: 0 }));
    const total = status === 200 && data ? data.total || 0 : 0;
    messagesLine.hidden = !total;
    if (!total) return;
    const said = total === 1 ? T.messages.one : T.messages.many.replace('{n}', total);
    messagesLine.innerHTML = `<span>${esc(said)}</span><span class="notice-open">${esc(T.openMessages)} →</span>`;
  }

  async function notifications() {
    list.innerHTML = `<li class="notice-empty">${esc(T.loading)}</li>`;
    const { status, data } = await S.call('/accounts/me/notifications', { auth }).catch(() => ({ status: 0 }));
    if (status === 401) {
      location.href = '../login/' + S.keep;
      return;
    }
    if (status !== 200 || !data) {
      list.innerHTML = `<li class="notice-empty alert error">${esc(T.network)}</li>`;
      return;
    }
    const all = data.notifications || [];
    list.innerHTML = all.length ? all.map(item).join('') : `<li class="notice-empty">${esc(T.none)}</li>`;
    // What the page shows is read: the newest one, and every one before it. The new ones stay marked on this visit.
    if (data.unread > 0 && all.length) {
      await command('/accounts/me/notifications/read', { body: { upTo: all[0].id }, auth, quiet: true });
      window.dispatchEvent(new Event('akoste:unread-changed'));
    }
  }

  messages();
  notifications();
})();
