// Messages: the account's conversations (GET /conversations/mine), latest first, with what is unread in each, and one
// conversation at #<id> (GET /conversations/{id}), marked read as it is opened (POST /conversations/{id}/read). Writing sends
// a message (POST /conversations/{id}/messages) with the files uploaded first (POST /conversations/{id}/attachments); a first
// message about a listing, from its page or a booking, comes as ?listing=<id>[&booking=<id>] and starts the conversation
// (POST /conversations), or adds to the one that exists. A message of the other side can be reported (POST
// /messages/{id}/report). The conversation with the Akoste team (ADR 133) is one of them (GET /team-conversation), answered
// there (POST /team-conversation/messages) and marked read (POST /team-conversations/{id}/read); #team writes to it first.
// For an administrator (ADR 153), the page opens with the team's inbox: every account's conversation with the team, the
// latest first, with what no administrator has read (GET /team-conversations, refused to anyone else); one at #inbox-<id>
// (GET /team-conversations/{id}), marked read for the team as it is opened and answered as the team (POST /team-messages to
// that one account).
// The page decides nothing: what is masked, refused or unread is the API's, shown in the page's words.
(() => {
  const T = window.OPENSTAY_UI;
  const S = window.OpenStay;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../login/' });
  const esc = S.esc;
  const when = iso => S.when(iso, T.locale);
  const listBody = document.getElementById('list-body');
  const pane = document.getElementById('thread');
  const layout = document.getElementById('messages');
  const POLL_MS = 15000;

  if (!S.api) {
    show('notice', T.prelaunch);
    return;
  }
  const toLogin = () => {
    const next = location.pathname + location.search + location.hash;
    location.href = '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(next);
  };
  const auth = S.token.get();
  if (!auth) {
    toLogin();
    return;
  }
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));

  let me = null;
  let openId = null;
  let shownCount = 0;
  let poll = null;
  const listings = new Map();
  let team = null;
  let inbox = null; // the team's conversations, for an administrator; null for anyone else
  let inboxAllowed = true; // asked until the API refuses it once
  const INBOX = 'inbox-';

  async function whoAmI() {
    if (me) return me;
    const r = await S.call('/accounts/me', { auth });
    if (r.status === 401) return (S.token.clear(), toLogin(), null);
    me = r.status === 200 ? r.data : null;
    return me;
  }

  async function listing(id) {
    if (!listings.has(id)) {
      const r = await S.call('/listings/' + encodeURIComponent(id));
      listings.set(id, r.status === 200 && r.data ? r.data : null);
    }
    return listings.get(id);
  }
  const listingName = l => (l ? `${l.title || T.aListing}${l.city ? ', ' + l.city : ''}` : T.aListing);
  const otherSide = c => (me && c.travellerId === me.id ? T.host : T.traveller);

  // ---- routing ------------------------------------------------------------------------------------------------------
  async function route() {
    hide();
    stopPolling();
    const id = decodeURIComponent(location.hash.replace(/^#/, ''));
    const about = S.params.get('listing');
    if (!(await whoAmI())) return void (listBody.innerHTML = `<p class="alert error">${esc(T.network)}</p>`);
    await list(id);
    if (id.startsWith(INBOX) && inbox) await openInbox(id.slice(INBOX.length));
    else if (id === 'team' || (id && team && team.id === id)) await openTeam();
    else if (id) await open(id);
    else if (about) await compose(about, S.params.get('booking'));
    else closePane();
  }
  window.addEventListener('hashchange', route);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopPolling();
    else if (openId) startPolling();
  });
  route();

  function closePane() {
    openId = null;
    layout.classList.remove('has-thread');
    pane.innerHTML = `<div class="thread-empty"><p class="muted">${esc(T.pick)}</p></div>`;
  }
  function startPolling() {
    stopPolling();
    poll = setInterval(
      () =>
        openId &&
        !document.hidden &&
        (openId === 'team' ? refreshTeam() : openId.startsWith(INBOX) ? refreshInbox(openId) : refresh(openId)),
      POLL_MS,
    );
  }
  function stopPolling() {
    if (poll) clearInterval(poll);
    poll = null;
  }

  // ---- the list -----------------------------------------------------------------------------------------------------
  async function list(selected) {
    const [r, t, x] = await Promise.all([
      S.call('/conversations/mine', { auth }),
      S.call('/team-conversation', { auth }),
      inboxAllowed ? S.call('/team-conversations', { auth }) : Promise.resolve(null),
    ]);
    if (r.status === 401) return (S.token.clear(), toLogin());
    if (r.status !== 200) return void (listBody.innerHTML = `<p class="alert error">${esc(T.network)}</p>`);
    team = t.status === 200 && t.data && t.data.id ? t.data : null;
    if (x && (x.status === 403 || x.status === 404)) inboxAllowed = false;
    inbox = x && x.status === 200 && Array.isArray(x.data) ? x.data : inboxAllowed ? inbox : null;
    const inboxPart = inbox ? inboxList(selected) : null;
    const mineTitle = inbox ? `<h2 class="convo-section">${esc(T.mine)}</h2>` : '';
    const rows = r.data.slice();
    if (team)
      rows.push({ team: true, id: team.id, unread: team.unread, lastMessageAt: team.messages.at(-1)?.sentAt || '' });
    const conversations = rows.sort((a, b) => (a.lastMessageAt < b.lastMessageAt ? 1 : -1));
    const toTeam = `<p class="small team-link"><a href="#team">${esc(T.writeTeam)}</a></p>`;
    if (!conversations.length) {
      listBody.innerHTML = `${mineTitle}<div class="empty"><p>${esc(T.none)}</p><p class="muted small">${esc(T.noneHint)}</p><a class="pill-btn primary" href="../">${esc(T.findOne)}</a></div>${toTeam}`;
      if (inboxPart) listBody.prepend(inboxPart);
      return;
    }
    if (team && (selected === 'team' || selected === team.id)) selected = team.id;
    const ul = document.createElement('ul');
    ul.className = 'convo-list';
    for (const c of conversations) {
      const l = c.team ? null : await listing(c.listingId);
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.className = 'convo-row' + (c.unread ? ' unread' : '') + (c.id === selected ? ' current' : '');
      a.href = '#' + encodeURIComponent(c.id);
      if (c.id === selected) a.setAttribute('aria-current', 'page');
      const unread = c.unread
        ? `<span class="count-badge" aria-label="${esc(T.unreadCount.replace('{n}', c.unread))}">${c.unread}</span>`
        : '';
      a.innerHTML = c.team
        ? `<span class="convo-main"><b>${esc(T.team)}</b><span class="muted small">${esc(when(c.lastMessageAt))}</span></span>${unread}`
        : `<span class="convo-main"><b>${esc(listingName(l))}</b><span class="muted small">${esc(otherSide(c))} · ${esc(when(c.lastMessageAt))}</span></span>${unread}`;
      li.appendChild(a);
      ul.appendChild(li);
    }
    listBody.replaceChildren(ul);
    if (mineTitle) listBody.insertAdjacentHTML('afterbegin', mineTitle);
    if (inboxPart) listBody.prepend(inboxPart);
    if (!team) listBody.insertAdjacentHTML('beforeend', toTeam);
  }

  // ---- the team's inbox, for an administrator (ADR 153) ---------------------------------------------------------------
  function inboxList(selected) {
    const part = document.createElement('div');
    part.className = 'inbox';
    const unread = inbox.reduce((sum, c) => sum + (c.unread || 0), 0);
    part.innerHTML = `<h2 class="convo-section" id="inbox-title">${esc(T.inbox)}${unread ? ` <span class="count-badge" aria-label="${esc(T.unreadCount.replace('{n}', unread))}">${unread}</span>` : ''}</h2>`;
    if (!inbox.length) {
      part.insertAdjacentHTML('beforeend', `<p class="muted small inbox-empty">${esc(T.inboxNone)}</p>`);
      return part;
    }
    const ul = document.createElement('ul');
    ul.className = 'convo-list';
    ul.setAttribute('aria-labelledby', 'inbox-title');
    for (const c of inbox) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      const current = selected === INBOX + c.id;
      a.className = 'convo-row' + (c.unread ? ' unread' : '') + (current ? ' current' : '');
      a.href = '#' + INBOX + encodeURIComponent(c.id);
      if (current) a.setAttribute('aria-current', 'page');
      const count = c.unread
        ? `<span class="count-badge" aria-label="${esc(T.unreadCount.replace('{n}', c.unread))}">${c.unread}</span>`
        : '';
      a.innerHTML = `<span class="convo-main"><b></b><span class="muted small"></span></span>${count}`;
      a.querySelector('b').textContent = c.email || T.noEmail;
      const last = c.lastMessage;
      a.querySelector('.muted').textContent = last
        ? `${last.fromTeam ? T.team : T.account} · ${when(last.sentAt)} · ${last.text.slice(0, 60)}`
        : '';
      li.appendChild(a);
      ul.appendChild(li);
    }
    part.appendChild(ul);
    return part;
  }

  async function openInbox(id) {
    openId = INBOX + id;
    shownCount = 0;
    layout.classList.add('has-thread');
    pane.innerHTML = `<p class="muted">${esc(T.loading)}</p>`;
    const r = await S.call('/team-conversations/' + encodeURIComponent(id), { auth });
    if (r.status === 401) return (S.token.clear(), toLogin());
    if (r.status === 404 || r.status === 403)
      return void (pane.innerHTML = `${back()}<p class="alert error">${esc(T.notFound)}</p>`);
    if (r.status !== 200) return void (pane.innerHTML = `${back()}<p class="alert error">${esc(T.network)}</p>`);
    const c = r.data;
    pane.innerHTML = `
      ${back()}
      <div class="thread-head">
        <h2 id="thread-title"></h2>
        <p class="muted small">${esc(T.inboxHint)}</p>
      </div>
      <ol class="thread-messages" id="thread-messages" aria-labelledby="thread-title" aria-live="polite"></ol>
      ${composer(false)}`;
    pane.querySelector('#thread-title').textContent = c.email || T.noEmail;
    renderInbox(c);
    bindComposer(async text => {
      const done = await command('/team-messages', {
        body: { audience: { kind: 'accounts', accountIds: [c.accountId] }, text },
        auth,
      });
      if (!done) return false;
      await refreshInbox(openId);
      await list(openId);
      return true;
    });
    markInboxRead(c);
    startPolling();
  }

  async function refreshInbox(key) {
    const r = await S.call('/team-conversations/' + encodeURIComponent(key.slice(INBOX.length)), { auth });
    if (r.status !== 200 || openId !== key) return;
    if (r.data.messages.length !== shownCount) {
      renderInbox(r.data);
      markInboxRead(r.data);
    }
  }

  function markInboxRead(c) {
    if (!c.unread) return;
    S.call('/team-conversations/' + encodeURIComponent(c.id) + '/read', { method: 'POST', body: {}, auth })
      .then(r => (r.status === 202 ? S.settled(r.data.operationId, auth) : null))
      .then(() => list(openId))
      .then(() => window.dispatchEvent(new CustomEvent('openstay:unread-changed')))
      .catch(() => null);
  }

  function renderInbox(c) {
    const box = document.getElementById('thread-messages');
    if (!box) return;
    shownCount = c.messages.length;
    box.innerHTML = c.messages.length ? '' : `<li class="muted">${esc(T.noMessages)}</li>`;
    for (const m of c.messages) {
      const li = document.createElement('li');
      li.className = 'msg ' + (m.fromTeam ? 'mine' : 'theirs');
      li.innerHTML = `
        <div class="bubble"><span class="sr-only"></span><p class="msg-text"></p></div>
        <div class="msg-meta small muted"><span class="who"></span> · <time datetime="${esc(m.sentAt)}">${esc(when(m.sentAt))}</time></div>`;
      const who = m.fromTeam ? T.team : T.account;
      li.querySelector('.sr-only').textContent = who + ' :';
      li.querySelector('.who').textContent = who;
      li.querySelector('.msg-text').textContent = m.text;
      box.appendChild(li);
    }
    box.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }

  // ---- one conversation ---------------------------------------------------------------------------------------------
  async function open(id) {
    openId = id;
    shownCount = 0;
    layout.classList.add('has-thread');
    pane.innerHTML = `<p class="muted">${esc(T.loading)}</p>`;
    const r = await S.call('/conversations/' + encodeURIComponent(id), { auth });
    if (r.status === 401) return (S.token.clear(), toLogin());
    if (r.status === 404 || r.status === 403)
      return void (pane.innerHTML = `${back()}<p class="alert error">${esc(T.notFound)}</p>`);
    if (r.status !== 200) return void (pane.innerHTML = `${back()}<p class="alert error">${esc(T.network)}</p>`);
    const c = r.data;
    const l = await listing(c.listingId);
    pane.innerHTML = `
      ${back()}
      <div class="thread-head">
        <h2 id="thread-title">${esc(listingName(l))}</h2>
        <p class="muted small">${esc(T.with.replace('{who}', otherSide(c)))}${c.bookingId ? ` · <a href="${me.id === c.travellerId ? '../bookings/#' + encodeURIComponent(c.bookingId) : '../host/'}">${esc(T.seeBooking)}</a>` : ''}</p>
      </div>
      <ol class="thread-messages" id="thread-messages" aria-labelledby="thread-title" aria-live="polite"></ol>
      ${composer()}`;
    renderMessages(c);
    bindComposer(text => send(c.id, text), c.id);
    markRead(c.id);
    startPolling();
  }

  // ---- the conversation with the Akoste team -------------------------------------------------------------------------
  async function openTeam() {
    openId = 'team';
    shownCount = 0;
    layout.classList.add('has-thread');
    pane.innerHTML = `
      ${back()}
      <div class="thread-head">
        <h2 id="thread-title">${esc(T.team)}</h2>
        <p class="muted small">${esc(team ? T.teamHint : T.teamFirst)}</p>
      </div>
      <ol class="thread-messages" id="thread-messages" aria-labelledby="thread-title" aria-live="polite"></ol>
      ${composer(false)}`;
    renderTeam(team);
    bindComposer(async text => {
      const done = await command('/team-conversation/messages', { body: { text }, auth });
      if (!done) return false;
      await list('team');
      await refreshTeam();
      return true;
    });
    markTeamRead();
    startPolling();
  }

  async function refreshTeam() {
    const r = await S.call('/team-conversation', { auth });
    if (r.status !== 200 || openId !== 'team') return;
    team = r.data.id ? r.data : null;
    if (team && team.messages.length !== shownCount) {
      renderTeam(team);
      markTeamRead();
    }
  }

  function markTeamRead() {
    if (!team || !team.unread) return;
    S.call('/team-conversations/' + encodeURIComponent(team.id) + '/read', { method: 'POST', body: {}, auth })
      .then(r => (r.status === 202 ? S.settled(r.data.operationId, auth) : null))
      .then(() => list('team'))
      .then(() => window.dispatchEvent(new CustomEvent('openstay:unread-changed')))
      .catch(() => null);
  }

  function renderTeam(c) {
    const box = document.getElementById('thread-messages');
    if (!box) return;
    const messages = c ? c.messages : [];
    shownCount = messages.length;
    box.innerHTML = messages.length ? '' : `<li class="muted">${esc(T.noMessages)}</li>`;
    for (const m of messages) {
      const li = document.createElement('li');
      li.className = 'msg ' + (m.fromTeam ? 'theirs team' : 'mine');
      li.innerHTML = `
        <div class="bubble">
          <span class="sr-only">${esc(m.fromTeam ? T.team : T.you)} :</span>
          <p class="msg-text"></p>
        </div>
        <div class="msg-meta small muted">${m.fromTeam ? `${esc(T.team)} · ` : ''}<time datetime="${esc(m.sentAt)}">${esc(when(m.sentAt))}</time></div>`;
      li.querySelector('.msg-text').textContent = m.text;
      box.appendChild(li);
    }
    box.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }

  async function refresh(id) {
    const r = await S.call('/conversations/' + encodeURIComponent(id), { auth });
    if (r.status !== 200 || id !== openId) return;
    if (r.data.messages.length !== shownCount) {
      renderMessages(r.data);
      markRead(id);
    }
  }

  function markRead(id) {
    // Marking read is answered later; the list's count is read again once it is done, and a failure leaves the count as it was.
    S.call('/conversations/' + encodeURIComponent(id) + '/read', { method: 'POST', body: {}, auth })
      .then(r => (r.status === 202 ? S.settled(r.data.operationId, auth) : null))
      .then(() => list(openId))
      .then(() => window.dispatchEvent(new CustomEvent('openstay:unread-changed')))
      .catch(() => null);
  }

  function renderMessages(c) {
    const box = document.getElementById('thread-messages');
    if (!box) return;
    shownCount = c.messages.length;
    box.innerHTML = '';
    if (!c.messages.length) box.innerHTML = `<li class="muted">${esc(T.noMessages)}</li>`;
    for (const m of c.messages) {
      const mine = me && m.senderId === me.id;
      const li = document.createElement('li');
      li.className = 'msg ' + (mine ? 'mine' : 'theirs');
      const files = (m.attachments || [])
        .map(
          a =>
            `<li><button type="button" class="linkbtn file" data-file="${esc(a.id)}" data-name="${esc(a.name)}">${esc(a.name)}</button> <span class="muted small">${esc(size(a.size))}</span></li>`,
        )
        .join('');
      li.innerHTML = `
        <div class="bubble">
          <span class="sr-only">${esc(mine ? T.you : otherSide(c))} :</span>
          <p class="msg-text"></p>
          ${files ? `<ul class="files">${files}</ul>` : ''}
          ${m.masked ? `<p class="masked small">${esc(T.masked)}</p>` : ''}
        </div>
        <div class="msg-meta small muted"><time datetime="${esc(m.sentAt)}">${esc(when(m.sentAt))}</time>${mine ? '' : ` · <button type="button" class="linkbtn report" data-report="${esc(m.id)}">${esc(T.report)}</button>`}</div>`;
      li.querySelector('.msg-text').textContent = m.text;
      box.appendChild(li);
    }
    box.querySelectorAll('[data-file]').forEach(b => b.addEventListener('click', () => download(b)));
    box.querySelectorAll('[data-report]').forEach(b => b.addEventListener('click', () => reportForm(b)));
    box.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }

  // ---- a first message, from a listing or a booking ------------------------------------------------------------------
  async function compose(listingId, bookingId) {
    openId = null;
    layout.classList.add('has-thread');
    const l = await listing(listingId);
    pane.innerHTML = `
      ${back()}
      <div class="thread-head"><h2>${esc(listingName(l))}</h2><p class="muted small">${esc(T.firstMessage)}</p></div>
      ${composer(false)}`;
    bindComposer(async text => {
      const done = await command('/conversations', {
        body: { listingId, text, ...(bookingId ? { bookingId } : {}) },
        auth,
      });
      if (!done) return false;
      history.replaceState(null, '', location.pathname + S.keep + '#' + encodeURIComponent(done.result.id));
      await route();
      return true;
    });
  }

  // ---- writing ------------------------------------------------------------------------------------------------------
  function composer(files = true) {
    return `
      <form class="composer" id="composer" novalidate>
        <label class="sr-only" for="composer-text">${esc(T.write)}</label>
        <textarea id="composer-text" rows="2" maxlength="2000" placeholder="${esc(T.write)}" required></textarea>
        ${files ? `<label class="attach"><input type="file" id="composer-files" accept="application/pdf,image/jpeg,image/png" multiple aria-describedby="composer-hint" /><span aria-hidden="true">📎</span><span>${esc(T.attach)}</span></label>` : ''}
        <button class="pill-btn primary" type="submit">${esc(T.send)}</button>
        <p class="muted small composer-hint" id="composer-hint">${esc(files ? T.hint : T.hintText)}</p>
      </form>`;
  }

  function bindComposer(sendText, conversationId) {
    const form = document.getElementById('composer');
    const area = document.getElementById('composer-text');
    const input = document.getElementById('composer-files');
    const hint = document.getElementById('composer-hint');
    const said = hint.textContent;
    input?.addEventListener('change', () => {
      const names = Array.from(input.files || []).map(f => f.name);
      hint.textContent = names.length ? T.attached.replace('{files}', names.join(', ')) : said;
    });
    area.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) form.requestSubmit();
    });
    form.addEventListener('submit', e => {
      e.preventDefault();
      const text = area.value.trim();
      if (!text) return void (show('error', T.errors.InvalidMessageText), area.focus());
      const button = form.querySelector('button[type="submit"]');
      busy(button, async () => {
        hide();
        const ok = conversationId ? await send(conversationId, text, input) : await sendText(text);
        if (ok) {
          area.value = '';
          if (input) input.value = '';
          hint.textContent = said;
          area.focus();
        }
      });
    });
  }

  async function send(id, text, input) {
    const attachmentIds = [];
    for (const file of Array.from((input && input.files) || [])) {
      const up = await command(
        '/conversations/' + encodeURIComponent(id) + '/attachments?name=' + encodeURIComponent(file.name),
        { raw: await file.arrayBuffer(), auth },
      );
      if (!up) return false;
      attachmentIds.push(up.result.id);
    }
    const done = await command('/conversations/' + encodeURIComponent(id) + '/messages', {
      body: attachmentIds.length ? { text, attachmentIds } : { text },
      auth,
    });
    if (!done) return false;
    await refresh(id);
    await list(id);
    return true;
  }

  async function download(button) {
    try {
      const response = await fetch(S.api + '/attachments/' + encodeURIComponent(button.dataset.file), {
        headers: { authorization: 'Bearer ' + auth },
      });
      if (!response.ok) return show('error', T.fileGone);
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = button.dataset.name || 'file';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch {
      show('error', T.network);
    }
  }

  function reportForm(button) {
    const li = button.closest('li.msg');
    if (li.querySelector('.report-form')) return li.querySelector('textarea').focus();
    const form = document.createElement('form');
    form.className = 'report-form';
    form.innerHTML = `<label for="r-${esc(button.dataset.report)}">${esc(T.reportWhy)}</label><textarea id="r-${esc(button.dataset.report)}" rows="2" maxlength="500"></textarea><div class="actions"><button class="small-btn" type="submit">${esc(T.reportSend)}</button><button class="linkbtn" type="button">${esc(T.cancel)}</button></div>`;
    li.appendChild(form);
    form.querySelector('textarea').focus();
    form.querySelector('button[type="button"]').addEventListener('click', () => (form.remove(), button.focus()));
    form.addEventListener('submit', e => {
      e.preventDefault();
      busy(form.querySelector('button[type="submit"]'), async () => {
        hide();
        const done = await command('/messages/' + encodeURIComponent(button.dataset.report) + '/report', {
          body: { reason: form.querySelector('textarea').value.trim() },
          auth,
        });
        if (!done) return;
        form.remove();
        show('ok', T.reported);
      });
    });
  }

  const back = () => `<a class="back thread-back" href="#">${esc(T.back)}</a>`;
  function size(bytes) {
    const [b, kb, mb] = T.units;
    if (bytes < 1024) return `${bytes} ${b}`;
    if (bytes < 1048576) return `${Math.round(bytes / 1024)} ${kb}`;
    return `${(bytes / 1048576).toFixed(1)} ${mb}`;
  }
})();
