// The account page's security (ADR 155), in a real browser (Chromium, through Playwright): changing the email sends the
// password, and a code when two-factor sign-in is on, and keeps the new token it is answered; turning two-factor sign-in off
// sends the password beside the code and keeps the new token; "sign out everywhere" ends every session and goes to the
// sign-in; a refusal is said by its name; and axe's WCAG 2.2 AA rules, in both languages. The site is served from site/ by a
// static server in this process and the API is a fake answered here. `yarn test:web`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
// The web client as `yarn web:build` writes it (web/dist); SITE_ROOT, another build of it.
const SITE = join(process.cwd(), process.env.SITE_ROOT || 'web/dist');
const AXE = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
const API = 'https://api.akoste.exostic.com/v1';
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }; // prettier-ignore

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

/** The fake API: the signed-in account, what it was sent and with which token, and what it answers. */
function world({ twoFactor = false } = {}) {
  return { twoFactor, email: 'me@example.com', sent: [], sessionsEnded: false };
}

function answer(w, method, url, body, auth) {
  const path = url.slice(API.length).split('?')[0];
  const json = (status, data) => ({ status, data });
  if (method === 'GET' && path === '/accounts/me')
    return json(200, {
      id: 'me',
      email: w.email,
      roles: ['traveller'],
      emailVerified: true,
      twoFactor: w.twoFactor,
      language: 'fr',
    });
  if (method === 'PUT' && path === '/accounts/me/email') {
    w.sent.push({ path, body, auth });
    if (body.password !== 'the-password')
      return json(422, { error: 'WrongPassword', message: 'The password is wrong' });
    w.email = body.email;
    return json(200, { token: 'token-after-email' });
  }
  if (method === 'POST' && path === '/accounts/me/2fa/disable') {
    w.sent.push({ path, body, auth });
    w.twoFactor = false;
    return json(200, { token: 'token-after-2fa' });
  }
  if (method === 'POST' && path === '/accounts/me/sessions/end') {
    w.sent.push({ path, body, auth });
    w.sessionsEnded = true;
    return json(200, null);
  }
  return json(404, { message: 'Not found' });
}

async function open(path, w) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(API)) {
      if (request.method() === 'OPTIONS')
        return route.fulfill({
          status: 204,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'GET, POST, PUT, DELETE',
            'access-control-allow-headers': 'authorization, content-type, accept-language',
          },
        });
      let body;
      try {
        body = request.postData() ? JSON.parse(request.postData()) : undefined;
      } catch {
        body = undefined;
      }
      const auth = (request.headers().authorization || '').replace(/^Bearer /, '');
      const { status, data } = answer(w, request.method(), url, body, auth);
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
  await context.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('akoste.token', 'a-token');
      sessionStorage.setItem('seeded', '1');
    }
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', dialog => dialog.accept());
  await page.goto(`${origin}${path}`);
  // Changing the email folds under the identity: the person opens it.
  await page.waitForFunction(() => document.getElementById('me-email').textContent !== '…');
  await page.click('details[data-fold=email] > summary');
  await page.waitForSelector('#form-email');
  return { page, context, errors };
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

test('changing the email sends the password, says a wrong one by name, and keeps the token it is answered', async () => {
  const w = world();
  const { page, context, errors } = await open('/account/', w);
  try {
    await page.waitForFunction(() => document.getElementById('me-email').textContent === 'me@example.com');
    assert.equal(await page.evaluate(() => document.getElementById('email-code-field').hidden), true);
    await page.fill('#email-new', 'new@example.com');
    await page.fill('#email-password', 'not-it');
    await page.click('#form-email button[type="submit"]');
    await page.waitForSelector('#alert.error:not([hidden])');
    assert.match(await page.textContent('#alert.error:not([hidden])'), /mot de passe/i);

    await page.fill('#email-password', 'the-password');
    await page.click('#form-email button[type="submit"]');
    await page.waitForSelector('#alert.ok:not([hidden])');
    assert.deepEqual(w.sent.at(-1), {
      path: '/accounts/me/email',
      body: { email: 'new@example.com', password: 'the-password' },
      auth: 'a-token',
    });
    assert.equal(await page.evaluate(() => localStorage.getItem('akoste.token')), 'token-after-email');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('with two-factor sign-in on, changing the email and turning it off send a code beside the password', async () => {
  const w = world({ twoFactor: true });
  const { page, context, errors } = await open('/en/account/', w);
  try {
    await page.waitForFunction(() => document.getElementById('email-code-field').hidden === false);
    await page.fill('#email-new', 'other@example.com');
    await page.fill('#email-password', 'the-password');
    await page.fill('#email-code', '123 456');
    await page.click('#form-email button[type="submit"]');
    await page.waitForSelector('#alert.ok:not([hidden])');
    assert.deepEqual(w.sent.at(-1).body, { email: 'other@example.com', password: 'the-password', code: '123456' });

    await page.click('details[data-fold=security] > summary');
    await page.waitForSelector('#tfa-off');
    await page.fill('#tfa-off-password', 'the-password');
    await page.fill('#tfa-off-code', 'ABCDEFGHIJ');
    await page.click('#tfa-off button[type="submit"]');
    await page.waitForFunction(() => localStorage.getItem('akoste.token') === 'token-after-2fa');
    assert.deepEqual(w.sent.at(-1), {
      path: '/accounts/me/2fa/disable',
      body: { password: 'the-password', recoveryCode: 'ABCDEFGHIJ' },
      auth: 'token-after-email',
    });
    assert.deepEqual(await axe(page), []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('"sign out everywhere" ends every session, forgets the token and goes to the sign-in', async () => {
  const w = world();
  const { page, context, errors } = await open('/account/', w);
  try {
    assert.deepEqual(await axe(page), []);
    await page.click('details[data-fold=sessions] > summary');
    await page.click('#sessions-end');
    await page.waitForURL(/\/login\//, { timeout: 5000 });
    assert.equal(w.sessionsEnded, true);
    assert.equal(w.sent.at(-1).auth, 'a-token');
    assert.equal(await page.evaluate(() => localStorage.getItem('akoste.token')), null);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
