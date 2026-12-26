// The conversations with the Akoste team (ADR 133), in a real browser (Chromium, through Playwright): the administrators'
// page in both languages, on a phone and on a desktop, in the light and the dark scheme — writing to a group after reading how
// many accounts it reaches and confirming, to accounts chosen by their email, answering a conversation — and the account's side
// in its messages page: the team's conversation in its list, read as the team's, marked read, answered, or started from the
// link under the list; with axe's WCAG 2.2 AA rules. The API is a fake answered here: nothing outside is reached.
// `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each page and scheme.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
// The web client as `yarn web:build` writes it (web/dist); SITE_ROOT, another build of it.
const SITE = join(process.cwd(), process.env.SITE_ROOT || 'web/dist');
const AXE = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
const SHOTS = process.env.SCREENSHOTS || '';
const API = 'https://api.akoste.exostic.com/v1';

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.xml': 'application/xml', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' }; // prettier-ignore

let server;
let origin;
let browser;

before(async () => {
  server = createServer(async (req, res) => {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    if (path.endsWith('/')) path += 'index.html';
    try {
      const body = await readFile(join(SITE, path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end(await readFile(join(SITE, '404.html')));
    }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await new Promise(r => server?.close(r));
});

const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true };
const DESKTOP = { viewport: { width: 1280, height: 900 } };

/** The fake API's state: the signed-in account, its conversation with the team, and the administrators' side of it. */
function world({ team = true, admin = false } = {}) {
  return {
    admin,
    dialogs: [],
    sent: [],
    operations: {},
    team: team
      ? {
          id: 't1',
          unread: 1,
          messages: [
            {
              id: 'tm1',
              fromTeam: true,
              text: 'Bonjour, les conditions changent le 1er janvier.',
              sentAt: '2026-12-08T09:00:00Z',
            },
          ],
        }
      : null,
    conversations: [
      {
        id: 't1',
        accountId: 'a1',
        email: 'hote@example.com',
        unread: 1,
        messages: [
          {
            id: 'tm1',
            senderId: 'me',
            fromTeam: true,
            text: 'Bonjour, une question sur votre annonce.',
            sentAt: '2026-12-07T09:00:00Z',
          },
          { id: 'tm2', senderId: 'a1', fromTeam: false, text: 'Oui, je vous écoute.', sentAt: '2026-12-08T09:00:00Z' },
        ],
      },
      {
        id: 't2',
        accountId: 'a2',
        email: 'voyageur@example.com',
        unread: 0,
        messages: [
          {
            id: 'tm3',
            senderId: 'me',
            fromTeam: true,
            text: 'Bienvenue sur Akoste.',
            sentAt: '2026-12-01T09:00:00Z',
          },
        ],
      },
    ],
    accounts: { 'hote@example.com': 'a1', 'voyageur@example.com': 'a2' },
    groups: { hosts: 12, travellers: 30, everyone: 41 },
  };
}

function answer(w, method, url, body) {
  const [path, search] = url.slice(API.length).split('?');
  const query = new URLSearchParams(search || '');
  const json = (status, data) => ({ status, data });
  const accepted = result => {
    const id = 'op-' + Object.keys(w.operations).length;
    w.operations[id] = { status: 'SUCCESS', result };
    return json(202, { operationId: id });
  };
  const forbidden = () => json(403, { message: 'Forbidden', error: 'NotAnAdministrator' });
  let m;
  if (method === 'GET' && path === '/accounts/me')
    return json(200, { id: 'me', email: 'me@example.com', roles: ['traveller'], emailVerified: true, language: 'fr' });
  if (method === 'GET' && path === '/conversations/mine') return json(200, []);
  if (method === 'GET' && path === '/conversations/unread') return json(200, { total: w.team?.unread || 0 });
  if (method === 'GET' && path === '/team-conversation')
    return json(200, w.team || { id: null, messages: [], unread: 0 });
  if (method === 'POST' && path === '/team-conversation/messages') {
    w.sent.push({ toTeam: true, ...body });
    w.team = w.team || { id: 't9', unread: 0, messages: [] };
    w.team.messages.push({ id: 'n' + w.sent.length, fromTeam: false, text: body.text, sentAt: '2026-12-08T12:00:00Z' });
    return accepted({ conversationId: w.team.id });
  }
  if (method === 'POST' && (m = path.match(/^\/team-conversations\/([^/]+)\/read$/))) {
    w.sent.push({ read: m[1] });
    if (w.team && w.team.id === m[1]) w.team.unread = 0;
    const c = w.conversations.find(x => x.id === m[1]);
    if (c && w.admin) c.unread = 0;
    return accepted(undefined);
  }
  if (method === 'GET' && path === '/team-conversations') {
    if (!w.admin) return forbidden();
    return json(
      200,
      w.conversations
        .map(c => ({
          id: c.id,
          accountId: c.accountId,
          email: c.email,
          unread: c.unread,
          lastMessage: c.messages.at(-1),
        }))
        .sort((a, b) => (a.lastMessage.sentAt < b.lastMessage.sentAt ? 1 : -1)),
    );
  }
  if (method === 'GET' && (m = path.match(/^\/team-conversations\/([^/]+)$/))) {
    if (!w.admin) return forbidden();
    const c = w.conversations.find(x => x.id === m[1]);
    return c ? json(200, c) : json(404, { message: 'Not found', error: 'TeamConversationNotVisible' });
  }
  if (method === 'GET' && path === '/admin/accounts') {
    if (!w.admin) return forbidden();
    const id = w.accounts[query.get('email')];
    return id ? json(200, { id, email: query.get('email'), roles: ['host'] }) : json(404, { message: 'Not found' });
  }
  if (method === 'GET' && path === '/team-messages/audience') {
    if (!w.admin) return forbidden();
    const kind = query.get('kind');
    const ids = (query.get('accountIds') || '').split(',').filter(Boolean);
    return json(200, { recipients: kind === 'accounts' ? ids.length : w.groups[kind], unknown: [], digest: 'd' });
  }
  if (method === 'POST' && path === '/team-messages') {
    w.sent.push(body);
    const { kind, accountIds } = body.audience;
    const recipients = kind === 'accounts' ? accountIds.length : w.groups[kind];
    if (kind === 'accounts' && recipients === 1) {
      const c = w.conversations.find(x => x.accountId === accountIds[0]);
      c.messages.push({
        id: 'n' + w.sent.length,
        senderId: 'me',
        fromTeam: true,
        text: body.text,
        sentAt: '2026-12-08T13:00:00Z',
      });
      return accepted({ broadcastId: 'b' + w.sent.length, recipients, conversationId: c.id });
    }
    return accepted({ broadcastId: 'b' + w.sent.length, recipients });
  }
  if (method === 'GET' && (m = path.match(/^\/operations\/(.+)$/)))
    return json(200, w.operations[m[1]] || { status: 'PENDING' });
  if (method === 'GET' && path === '/admin/verification-requests') return w.admin ? json(200, []) : forbidden();
  if (method === 'GET' && path === '/push-subscriptions/key') return json(200, { publicKey: null });
  return json(404, { message: 'Not found' });
}

/** A page of a new context, signed in, with every outside request answered by the fake API or mocked. */
async function open(
  path,
  { device = DESKTOP, colorScheme = 'light', w = world(), wait, notifications, dialogs = true } = {},
) {
  const context = await browser.newContext({ ...device, colorScheme });
  // Headless Chromium answers every page that notifications are denied: a test of a browser that has not asked yet says so.
  if (notifications)
    await context.addInitScript(
      state => Object.defineProperty(Notification, 'permission', { get: () => state }),
      notifications,
    );
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(API)) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204 });
      let body;
      try {
        body = request.postData() ? JSON.parse(request.postData()) : undefined;
      } catch {
        body = undefined;
      }
      const { status, data } = answer(w, request.method(), url, body);
      return route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: data === undefined || data === null ? '' : JSON.stringify(data),
      });
    }
    if (/fonts\.(googleapis|gstatic)\.com/.test(url))
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>mocked</title>' });
  });
  await context.addInitScript(() => localStorage.setItem('akoste.token', 'a-token'));
  const page = await context.newPage();
  page.on('dialog', dialog => (w.dialogs.push(dialog.message()), dialogs ? dialog.accept() : dialog.dismiss()));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const response = await page.goto(`${origin}${path}`);
  if (wait) await page.waitForSelector(wait);
  return { page, context, response, errors, w };
}

async function axe(page) {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    });
    return result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`);
  });
}

async function fits(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `the page is ${overflow}px wider than the screen`);
}

async function shot(page, name) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}

for (const { path, lang, h1 } of [
  { path: '/admin/messages/', lang: 'fr', h1: "Messages de l'équipe" },
  { path: '/en/admin/messages/', lang: 'en', h1: 'Team messages' },
]) {
  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      test(`${path}#t1 on a ${deviceName}, ${colorScheme}: the composer and a conversation, fits, and passes axe`, async () => {
        const { page, context, response, errors } = await open(path + '#t1', {
          device,
          colorScheme,
          w: world({ admin: true }),
          wait: '.msg',
        });
        try {
          assert.equal(response.status(), 200);
          assert.equal(await page.getAttribute('html', 'lang'), lang);
          assert.equal((await page.textContent('h1')).trim(), h1);
          assert.equal(await page.locator('.msg.mine').count(), 1);
          assert.equal(await page.locator('.msg.theirs').count(), 1);
          await fits(page);
          assert.deepEqual(await axe(page), []);
          assert.deepEqual(errors, []);
          await shot(page, `admin-messages-${lang}-${deviceName}-${colorScheme}`);
        } finally {
          await context.close();
        }
      });
    }
  }
}

test('an administrator writes to a group: the count first, a confirmation, then the message', async () => {
  const { page, context, w, errors } = await open('/admin/messages/', {
    w: world({ admin: true }),
    wait: '.convo-row',
  });
  try {
    assert.match(await page.textContent('#reach'), /Ajoutez au moins un compte/);
    await page.click('label.chip-pick:has(input[value="hosts"])');
    await page.waitForFunction(() => /12 compte/.test(document.getElementById('reach').textContent));
    assert.equal(await page.locator('#chosen-box').isHidden(), true);
    assert.equal((await page.textContent('#send')).trim(), 'Envoyer à 12 compte(s)');
    await page.fill('#team-text', '  Les conditions changent le 1er janvier.  ');
    await page.click('#send');
    await page.waitForFunction(() => /envoyé à 12/.test(document.getElementById('alert').textContent));
    assert.match(w.dialogs[0], /12 compte\(s\)/);
    assert.deepEqual(w.sent.at(-1), { audience: { kind: 'hosts' }, text: 'Les conditions changent le 1er janvier.' });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('an administrator who does not confirm sends nothing', async () => {
  const { page, context, w } = await open('/admin/messages/', {
    w: world({ admin: true }),
    wait: '.convo-row',
    dialogs: false,
  });
  try {
    await page.click('label.chip-pick:has(input[value="everyone"])');
    await page.waitForFunction(() => /41 compte/.test(document.getElementById('reach').textContent));
    await page.fill('#team-text', 'Bonjour à tous');
    await page.click('#send');
    assert.equal(w.dialogs.length, 1);
    assert.deepEqual(w.sent, []);
  } finally {
    await context.close();
  }
});

test('an administrator chooses accounts by their email', async () => {
  const { page, context, w, errors } = await open('/admin/messages/', {
    w: world({ admin: true }),
    wait: '.convo-row',
  });
  try {
    await page.fill('#find-email', 'hote@example.com');
    await page.press('#find-email', 'Enter');
    await page.waitForSelector('#chosen li');
    await page.fill('#find-email', 'nobody@example.com');
    await page.click('#find');
    await page.waitForFunction(() => /Aucun compte/.test(document.getElementById('alert').textContent));
    await page.fill('#find-email', 'voyageur@example.com');
    await page.click('#find');
    await page.waitForFunction(() => document.querySelectorAll('#chosen li').length === 2);
    await page.waitForFunction(() => /2 compte/.test(document.getElementById('reach').textContent));
    await page.click('#chosen [data-remove="a2"]');
    await page.waitForFunction(() => /1 compte/.test(document.getElementById('reach').textContent));
    await page.fill('#team-text', 'Une question sur votre annonce');
    await page.click('#send');
    await page.waitForFunction(() => location.hash === '#t1');
    // Opening the new conversation marks it read too, sometimes before this line: the message is the last one sent.
    assert.deepEqual(w.sent.filter(each => !('read' in each)).at(-1), {
      audience: { kind: 'accounts', accountIds: ['a1'] },
      text: 'Une question sur votre annonce',
    });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('an administrator opens a conversation, which is marked read for the team, and answers it', async () => {
  const { page, context, w, errors } = await open('/admin/messages/', {
    w: world({ admin: true }),
    wait: '.convo-row',
  });
  try {
    assert.deepEqual(await page.$$eval('.convo-row b', bs => bs.map(b => b.textContent)), [
      'hote@example.com',
      'voyageur@example.com',
    ]);
    assert.equal(await page.locator('.convo-row.unread .count-badge').textContent(), '1');
    await page.click('.convo-row >> nth=0');
    await page.waitForSelector('.msg');
    await page.waitForFunction(() => !document.querySelector('.convo-row.unread'));
    await page.fill('#composer-text', 'Merci, à bientôt');
    await page.press('#composer-text', 'Control+Enter');
    await page.waitForFunction(() => document.querySelectorAll('.msg').length === 3);
    assert.deepEqual(w.sent.at(-1), { audience: { kind: 'accounts', accountIds: ['a1'] }, text: 'Merci, à bientôt' });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('the page refuses an account that is not an administrator', async () => {
  const { page, context, w } = await open('/admin/messages/', { w: world({ admin: false }) });
  try {
    await page.waitForFunction(() => /administrateur/.test(document.getElementById('alert').textContent));
    assert.equal(await page.locator('.convo-row').count(), 0);
    assert.deepEqual(w.sent, []);
  } finally {
    await context.close();
  }
});

for (const { path, team } of [
  { path: '/messages/', team: 'Équipe Akoste' },
  { path: '/en/messages/', team: 'Akoste team' },
]) {
  for (const colorScheme of ['light', 'dark']) {
    test(`${path}#t1, ${colorScheme}: the conversation with the team reads as the team's, and passes axe`, async () => {
      const { page, context, errors } = await open(path + '#t1', { colorScheme, device: PHONE, wait: '.msg' });
      try {
        assert.equal((await page.textContent('#thread-title')).trim(), team);
        assert.equal(await page.locator('.msg.theirs.team').count(), 1);
        assert.match(await page.locator('.msg-meta').first().textContent(), new RegExp(team));
        await fits(page);
        assert.deepEqual(await axe(page), []);
        assert.deepEqual(errors, []);
        await shot(page, `team-conversation-${path.includes('/en/') ? 'en' : 'fr'}-${colorScheme}`);
      } finally {
        await context.close();
      }
    });
  }
}

test('the account reads the team in its list, opens it, which marks it read, and answers', async () => {
  const { page, context, w, errors } = await open('/messages/', { wait: '.convo-row' });
  try {
    assert.equal((await page.textContent('.convo-row b')).trim(), 'Équipe Akoste');
    assert.equal(await page.locator('.convo-row.unread .count-badge').textContent(), '1');
    assert.equal(await page.locator('.team-link').count(), 0);
    assert.equal(await page.locator('.inbox').count(), 0);
    await page.click('.convo-row');
    await page.waitForSelector('.msg');
    await page.waitForFunction(() => !document.querySelector('.convo-row.unread'));
    assert.deepEqual(w.sent[0], { read: 't1' });
    await page.fill('#composer-text', 'Bien reçu, merci.');
    await page.click('#composer button[type="submit"]');
    await page.waitForFunction(() => document.querySelectorAll('.msg').length === 2);
    assert.deepEqual(w.sent.at(-1), { toTeam: true, text: 'Bien reçu, merci.' });
    assert.equal(await page.locator('.msg.mine').count(), 1);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('an account the team never wrote to writes to it first, from the link under its list', async () => {
  const { page, context, w, errors } = await open('/messages/', { w: world({ team: false }), wait: '.team-link' });
  try {
    assert.equal(await page.locator('.convo-row').count(), 0);
    await page.click('.team-link a');
    await page.waitForSelector('#composer-text');
    assert.match(await page.textContent('.thread-head'), /lu par l'équipe Akoste/);
    await page.fill('#composer-text', 'Bonjour, une question.');
    await page.click('#composer button[type="submit"]');
    await page.waitForSelector('.convo-row');
    assert.deepEqual(w.sent.at(-1), { toTeam: true, text: 'Bonjour, une question.' });
    assert.equal((await page.textContent('.convo-row b')).trim(), 'Équipe Akoste');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

// The administrators' channel in the messages page (ADR 153): the team's inbox above their own conversations.
for (const { path, lang, inbox } of [
  { path: '/messages/', lang: 'fr', inbox: 'Boîte de l’équipe' },
  { path: '/en/messages/', lang: 'en', inbox: 'Team inbox' },
]) {
  for (const colorScheme of ['light', 'dark']) {
    test(`${path}#inbox-t1 for an administrator, ${colorScheme}: the team's inbox and a conversation, fits, and passes axe`, async () => {
      const { page, context, errors } = await open(path + '#inbox-t1', {
        colorScheme,
        device: PHONE,
        w: world({ admin: true }),
        wait: '.msg',
      });
      try {
        assert.equal(await page.getAttribute('html', 'lang'), lang);
        assert.equal((await page.textContent('#thread-title')).trim(), 'hote@example.com');
        assert.equal(await page.locator('.msg.mine').count(), 1);
        assert.equal(await page.locator('.msg.theirs').count(), 1);
        await fits(page);
        assert.deepEqual(await axe(page), []);
        assert.deepEqual(errors, []);
        await shot(page, `team-inbox-${lang}-${colorScheme}`);
      } finally {
        await context.close();
      }
      const desktop = await open(path, { colorScheme, w: world({ admin: true }), wait: '.inbox .convo-row' });
      try {
        assert.match(await desktop.page.textContent('.inbox h2'), new RegExp(inbox));
        await fits(desktop.page);
        assert.deepEqual(await axe(desktop.page), []);
        assert.deepEqual(desktop.errors, []);
        await shot(desktop.page, `team-inbox-list-${lang}-${colorScheme}`);
      } finally {
        await desktop.context.close();
      }
    });
  }
}

test('an administrator reads the team’s inbox in the messages page, opens a conversation, which is marked read, and answers it', async () => {
  const { page, context, w, errors } = await open('/messages/', {
    w: world({ admin: true }),
    wait: '.inbox .convo-row',
  });
  try {
    assert.deepEqual(await page.$$eval('.inbox .convo-row b', bs => bs.map(b => b.textContent)), [
      'hote@example.com',
      'voyageur@example.com',
    ]);
    assert.equal(await page.locator('.inbox h2 .count-badge').textContent(), '1');
    assert.equal(await page.locator('.inbox .convo-row.unread .count-badge').textContent(), '1');
    // The administrator's own conversation with the team stays below, under its own title.
    assert.match(await page.textContent('#list-body'), /Mes conversations/);
    // The bar's badge counts the team's unread beside the administrator's own.
    await page.waitForFunction(() => document.querySelector('a[data-unread] .count-badge')?.textContent === '2');
    await page.click('.inbox .convo-row >> nth=0');
    await page.waitForSelector('.msg');
    assert.match(page.url(), /#inbox-t1$/);
    await page.waitForFunction(() => !document.querySelector('.inbox .convo-row.unread'));
    assert.deepEqual(w.sent[0], { read: 't1' });
    await page.fill('#composer-text', 'Merci, à bientôt');
    await page.press('#composer-text', 'Control+Enter');
    await page.waitForFunction(() => document.querySelectorAll('.msg').length === 3);
    assert.deepEqual(w.sent.at(-1), { audience: { kind: 'accounts', accountIds: ['a1'] }, text: 'Merci, à bientôt' });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
