// The Port Ouvert team's messages (ADR 133), for an administrator. Writing: an audience — chosen accounts, found by their email
// (GET /admin/accounts?email=), every host, every traveller or everyone — and a text; how many accounts it reaches is read
// before it is sent (GET /team-messages/audience), and sending asks to confirm that number (POST /team-messages). The
// conversations of accounts with the team, the latest first, with what no administrator has read (GET /team-conversations);
// one at #<id> (GET /team-conversations/{id}), marked read for the team as it is opened (POST /team-conversations/{id}/read)
// and answered as a message to that one account. The page decides nothing: who may, and what is refused, is the API's.
(() => {
  const T = window.OPENSTAY_UI;
  const S = window.OpenStay;
  const alertBox = document.getElementById('alert');
  const up = location.pathname.includes('/en/') ? '../../../' : '../../';
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: up + 'login/' });
  const esc = S.esc;
  const when = iso => S.when(iso, T.locale);
  const composeBox = document.getElementById('compose');
  const listBody = document.getElementById('list-body');
  const pane = document.getElementById('thread');
  const layout = document.getElementById('messages');

  if (!S.api) return show('notice', T.prelaunch);
  const auth = S.token.get();
  if (!auth)
    return void (location.href =
      up + 'login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(location.pathname + location.hash));
  document.getElementById('signout').addEventListener('click', () => {
    S.token.clear();
    location.href = up + S.keep;
  });
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));

  const refused = r => {
    if (r.status === 401) return (S.token.clear(), (location.href = up + 'login/' + S.keep), true);
    if (r.status === 403) return (show('error', T.errors.NotAnAdministrator), true);
    return false;
  };

  // ---- writing ------------------------------------------------------------------------------------------------------
  const chosen = new Map(); // id → email
  let reach = null;
  let counting = 0;

  composeBox.innerHTML = `
    <form id="compose-form" novalidate>
      <fieldset class="setting-family">
        <legend>${esc(T.to)}</legend>
        <div class="chips-pick">${Object.entries(T.audiences)
          .map(
            ([kind, label], i) =>
              `<label class="chip-pick"><input type="radio" name="kind" value="${esc(kind)}" ${i === 0 ? 'checked' : ''} /><span>${esc(label)}</span></label>`,
          )
          .join('')}</div>
      </fieldset>
      <div id="chosen-box">
        <div class="field team-find">
          <label for="find-email">${esc(T.email)}</label>
          <div class="inline-field">
            <input id="find-email" type="email" autocomplete="off" />
            <button class="pill-btn" type="button" id="find">${esc(T.add)}</button>
          </div>
        </div>
        <ul class="chips-list" id="chosen" aria-live="polite"></ul>
      </div>
      <div class="field">
        <label for="team-text">${esc(T.text)}</label>
        <textarea id="team-text" rows="5" maxlength="2000" aria-describedby="team-text-hint"></textarea>
        <p class="muted small" id="team-text-hint">${esc(T.textHint)}</p>
      </div>
      <p class="muted" id="reach" aria-live="polite"></p>
      <button class="pill-btn primary" type="submit" id="send">${esc(T.sendNone)}</button>
    </form>`;
  const form = document.getElementById('compose-form');
  const kind = () => form.elements.kind.value;
  const sendButton = document.getElementById('send');
  const emailInput = document.getElementById('find-email');

  form.addEventListener('change', e => {
    if (e.target.name === 'kind') audienceChanged();
  });
  document.getElementById('find').addEventListener('click', e => busy(e.currentTarget, addAccount));
  emailInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      document.getElementById('find').click();
    }
  });
  audienceChanged();

  async function addAccount() {
    hide();
    const email = emailInput.value.trim();
    if (!email) return;
    const r = await S.call('/admin/accounts?email=' + encodeURIComponent(email), { auth });
    if (refused(r)) return;
    if (r.status === 404) return show('error', T.noAccount);
    if (r.status !== 200) return show('error', T.network);
    if (chosen.has(r.data.id)) return show('notice', T.already);
    chosen.set(r.data.id, r.data.email);
    emailInput.value = '';
    renderChosen();
    await count();
  }

  function renderChosen() {
    const ul = document.getElementById('chosen');
    ul.innerHTML = [...chosen]
      .map(
        ([id, email]) =>
          `<li>${esc(email)} <button type="button" class="linkbtn" data-remove="${esc(id)}" aria-label="${esc(T.remove.replace('{email}', email))}">×</button></li>`,
      )
      .join('');
    ul.querySelectorAll('[data-remove]').forEach(b =>
      b.addEventListener('click', () => {
        chosen.delete(b.dataset.remove);
        renderChosen();
        count();
        emailInput.focus();
      }),
    );
  }

  function audienceChanged() {
    document.getElementById('chosen-box').hidden = kind() !== 'accounts';
    count();
  }

  function audience() {
    return kind() === 'accounts' ? { kind: 'accounts', accountIds: [...chosen.keys()] } : { kind: kind() };
  }

  // How many accounts the audience holds now: read again whenever it changes, shown before anything is sent.
  async function count() {
    const ticket = ++counting;
    reach = null;
    const a = audience();
    const said = document.getElementById('reach');
    sendButton.textContent = T.sendNone;
    if (a.kind === 'accounts' && !a.accountIds.length) return void (said.textContent = T.noneChosen);
    said.textContent = T.loading;
    const query = new URLSearchParams({ kind: a.kind });
    if (a.accountIds) query.set('accountIds', a.accountIds.join(','));
    const r = await S.call('/team-messages/audience?' + query, { auth });
    if (ticket !== counting) return;
    if (refused(r)) return void (said.textContent = '');
    if (r.status !== 200) return void (said.textContent = T.network);
    reach = r.data.recipients;
    said.textContent =
      (reach ? T.reach.replace('{n}', reach) : T.reachNone) +
      (r.data.unknown.length ? ' ' + T.unknownIds.replace('{ids}', r.data.unknown.join(', ')) : '');
    if (reach) sendButton.textContent = T.send.replace('{n}', reach);
  }

  form.addEventListener('submit', e => {
    e.preventDefault();
    const text = document.getElementById('team-text').value.trim();
    if (!text) return void (show('error', T.errors.InvalidMessageText), document.getElementById('team-text').focus());
    const a = audience();
    if (a.kind === 'accounts' && !a.accountIds.length) return void (show('error', T.noneChosen), emailInput.focus());
    if (reach && !window.confirm(T.confirm.replace('{n}', reach))) return;
    busy(sendButton, async () => {
      hide();
      const done = await command('/team-messages', { body: { audience: a, text }, auth });
      if (!done) return;
      document.getElementById('team-text').value = '';
      chosen.clear();
      renderChosen();
      show('ok', esc(T.sent.replace('{n}', done.result.recipients)));
      await list(openId);
      if (done.result.conversationId && done.result.recipients === 1) location.hash = done.result.conversationId;
      else await count();
    });
  });

  // ---- the conversations --------------------------------------------------------------------------------------------
  let openId = null;

  async function route() {
    const id = decodeURIComponent(location.hash.replace(/^#/, ''));
    await list(id);
    if (id) await open(id);
    else closePane();
  }
  window.addEventListener('hashchange', route);
  route();

  function closePane() {
    openId = null;
    layout.classList.remove('has-thread');
    pane.innerHTML = `<div class="thread-empty"><p class="muted">${esc(T.pick)}</p></div>`;
  }

  async function list(selected) {
    const r = await S.call('/team-conversations', { auth });
    if (refused(r)) return void (listBody.innerHTML = '');
    if (r.status !== 200) return void (listBody.innerHTML = `<p class="alert error">${esc(T.network)}</p>`);
    if (!r.data.length) return void (listBody.innerHTML = `<div class="empty"><p>${esc(T.noConversations)}</p></div>`);
    const ul = document.createElement('ul');
    ul.className = 'convo-list';
    for (const c of r.data) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.className = 'convo-row' + (c.unread ? ' unread' : '') + (c.id === selected ? ' current' : '');
      a.href = '#' + encodeURIComponent(c.id);
      if (c.id === selected) a.setAttribute('aria-current', 'page');
      const unread = c.unread
        ? `<span class="count-badge" aria-label="${esc(T.unreadCount.replace('{n}', c.unread))}">${c.unread}</span>`
        : '';
      a.innerHTML = `<span class="convo-main"><b></b><span class="muted small"></span></span>${unread}`;
      a.querySelector('b').textContent = c.email || T.noEmail;
      a.querySelector('.muted').textContent =
        `${c.lastMessage.fromTeam ? T.team : T.account} · ${when(c.lastMessage.sentAt)} · ${c.lastMessage.text.slice(0, 60)}`;
      li.appendChild(a);
      ul.appendChild(li);
    }
    listBody.replaceChildren(ul);
  }

  async function open(id) {
    openId = id;
    layout.classList.add('has-thread');
    pane.innerHTML = `<p class="muted">${esc(T.loading)}</p>`;
    const r = await S.call('/team-conversations/' + encodeURIComponent(id), { auth });
    if (refused(r)) return void (pane.innerHTML = '');
    if (r.status === 404) return void (pane.innerHTML = `${back()}<p class="alert error">${esc(T.notFound)}</p>`);
    if (r.status !== 200) return void (pane.innerHTML = `${back()}<p class="alert error">${esc(T.network)}</p>`);
    const c = r.data;
    pane.innerHTML = `
      ${back()}
      <div class="thread-head"><h2 id="thread-title"></h2></div>
      <ol class="thread-messages" id="thread-messages" aria-labelledby="thread-title" aria-live="polite"></ol>
      <form class="composer" id="composer" novalidate>
        <label class="sr-only" for="composer-text">${esc(T.replyLabel)}</label>
        <textarea id="composer-text" rows="2" maxlength="2000" placeholder="${esc(T.replyLabel)}" required></textarea>
        <button class="pill-btn primary" type="submit">${esc(T.reply)}</button>
      </form>`;
    pane.querySelector('#thread-title').textContent = c.email || T.noEmail;
    const box = document.getElementById('thread-messages');
    for (const m of c.messages) {
      const li = document.createElement('li');
      li.className = 'msg ' + (m.fromTeam ? 'mine' : 'theirs');
      li.innerHTML = `<div class="bubble"><span class="sr-only"></span><p class="msg-text"></p></div>
        <div class="msg-meta small muted"><span class="who"></span> · <time datetime="${esc(m.sentAt)}">${esc(when(m.sentAt))}</time></div>`;
      const who = m.fromTeam ? T.team : T.account;
      li.querySelector('.sr-only').textContent = who + ' :';
      li.querySelector('.who').textContent = who;
      li.querySelector('.msg-text').textContent = m.text;
      box.appendChild(li);
    }
    box.lastElementChild?.scrollIntoView({ block: 'nearest' });
    const area = document.getElementById('composer-text');
    const composer = document.getElementById('composer');
    area.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) composer.requestSubmit();
    });
    composer.addEventListener('submit', e => {
      e.preventDefault();
      const text = area.value.trim();
      if (!text) return void (show('error', T.errors.InvalidMessageText), area.focus());
      busy(composer.querySelector('button'), async () => {
        hide();
        const done = await command('/team-messages', {
          body: { audience: { kind: 'accounts', accountIds: [c.accountId] }, text },
          auth,
        });
        if (!done) return;
        await list(id);
        await open(id);
        document.getElementById('composer-text')?.focus();
      });
    });
    if (c.unread) {
      S.call('/team-conversations/' + encodeURIComponent(id) + '/read', { method: 'POST', body: {}, auth })
        .then(x => (x.status === 202 ? S.settled(x.data.operationId, auth) : null))
        .then(() => list(openId))
        .catch(() => null);
    }
  }

  const back = () => `<a class="back thread-back" href="#">${esc(T.back)}</a>`;
})();
