// The site's defences against a link that points it elsewhere, in a real browser (Chromium, through Playwright). The site is served
// twice: as production serves it, at https://akoste.exostic.com (answered here from site/, never reached), and from this machine, at
// http://127.0.0.1. On the production page, `?api=` is ignored — the password, and the token, go to the configured API only, and
// no link carries the parameter on; on the local page, an http(s) `?api=` is heard, anything else is not. An address the API
// answers is followed only at https (a `javascript:` payment page is not), after signing in `next` leads to a page of this site
// only, and every page carries a Content-Security-Policy that keeps a script from sending to another host.
// The API is a fake answered here: nothing outside is reached. `node --test tests/site/security.browser.mjs`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

// The web client as `yarn web:build` writes it (web/dist); SITE_ROOT, another build of it.
const SITE = join(process.cwd(), process.env.SITE_ROOT || 'web/dist');
const PRODUCTION = 'https://akoste.exostic.com';
const API = 'https://api.akoste.exostic.com/v1';
const EVIL = 'https://evil.example';
const PASSWORD = 'a-long-password';

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.xml': 'application/xml', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' }; // prettier-ignore

/** A file of the site at `pathname`, as a static host answers it (404.html when there is none). */
async function file(pathname) {
  let path = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  if (path.endsWith('/')) path += 'index.html';
  try {
    return {
      status: 200,
      type: TYPES[extname(path)] || 'application/octet-stream',
      body: await readFile(join(SITE, path)),
    };
  } catch {
    return { status: 404, type: 'text/html', body: await readFile(join(SITE, '404.html')) };
  }
}

let server;
let local;
let localApi;
let browser;

before(async () => {
  server = createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://x').pathname;
    // A local API, on the same server, for `?api=` on the local page: it answers every read 404.
    if (pathname.startsWith('/local-api/')) {
      res.writeHead(404, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      return res.end('{"error":"NotFound"}');
    }
    const { status, type, body } = await file(pathname);
    res.writeHead(status, { 'content-type': type });
    res.end(body);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  local = `http://127.0.0.1:${server.address().port}`;
  localApi = `${local}/local-api`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await new Promise(r => server?.close(r));
});

/**
 * A browser context where the production site is answered from site/, the API by `answer`, and every other outside address
 * (evil.example among them) is recorded and answered with an empty page.
 */
async function open(url, { answer = () => ({ status: 404, data: { error: 'NotFound' } }), token } = {}) {
  const w = { api: [], elsewhere: [], violations: [] };
  const context = await browser.newContext({ serviceWorkers: 'block' });
  if (token) await context.addInitScript(t => localStorage.setItem('akoste.token', t), token);
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const request = route.request();
    const at = request.url();
    if (at.startsWith(PRODUCTION + '/')) {
      const { status, type, body } = await file(new URL(at).pathname);
      return route.fulfill({ status, contentType: type, body });
    }
    if (at.startsWith(API)) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }); // prettier-ignore
      const body = request.postData() ? JSON.parse(request.postData()) : undefined;
      w.api.push({ method: request.method(), path: at.slice(API.length), body });
      const { status, data } = answer(request.method(), at.slice(API.length), body);
      return route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(data) }); // prettier-ignore
    }
    w.elsewhere.push(at);
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>elsewhere</title>' });
  });
  const page = await context.newPage();
  await page.exposeFunction('reportViolation', v => w.violations.push(v));
  await page.addInitScript(() =>
    document.addEventListener('securitypolicyviolation', e =>
      window.reportViolation(`${e.effectiveDirective} ${e.blockedURI}`),
    ),
  );
  await page.goto(url);
  return { page, context, w };
}

const signIn = { status: 200, data: { token: 'a-token' } };
const login = (method, path) => (method === 'POST' && path === '/accounts/login' ? signIn : { status: 404, data: { error: 'NotFound' } }); // prettier-ignore

test('a production page ignores ?api=: the password goes to the configured API, and no link carries the parameter on', async () => {
  const { page, context, w } = await open(`${PRODUCTION}/login/?api=${encodeURIComponent(EVIL)}`, { answer: login });
  try {
    assert.equal(await page.evaluate(() => window.Akoste.api), API);
    assert.equal(await page.evaluate(() => window.Akoste.keep), '');
    for (const href of await page.locator('a[href]').evaluateAll(as => as.map(a => a.getAttribute('href'))))
      assert.doesNotMatch(href, /[?&]api=/, `${href} carries ?api= on`);
    await page.fill('#email', 'someone@example.com');
    await page.fill('#password', PASSWORD);
    await page.click('#submit');
    await page.waitForURL(`${PRODUCTION}/account/`);
    assert.deepEqual(w.api[0], { method: 'POST', path: '/accounts/login', body: { email: 'someone@example.com', password: PASSWORD } }); // prettier-ignore
    assert.deepEqual(
      w.elsewhere.filter(at => at.startsWith(EVIL)),
      [],
    );
  } finally {
    await context.close();
  }
});

test('a signed-in production page sends its token to the configured API only, whatever ?api= says', async () => {
  const { page, context, w } = await open(`${PRODUCTION}/bookings/?api=${encodeURIComponent(EVIL)}`, {
    token: 'a-token',
  });
  try {
    await page.waitForLoadState('networkidle');
    assert.ok(w.api.length > 0, 'the page read the API');
    assert.deepEqual(
      w.elsewhere.filter(at => at.startsWith(EVIL)),
      [],
    );
    assert.equal(await page.evaluate(() => window.Akoste.keep), '');
  } finally {
    await context.close();
  }
});

test('the embed widget on production ignores ?api= and does not hand it to the listing page', async () => {
  const { page, context, w } = await open(`${PRODUCTION}/embed/listing.html?id=l1&api=${encodeURIComponent(EVIL)}`);
  try {
    await page.waitForLoadState('networkidle');
    assert.ok(w.api.some(call => call.path === '/listings/l1'));
    assert.deepEqual(
      w.elsewhere.filter(at => at.startsWith(EVIL)),
      [],
    );
    assert.doesNotMatch(await page.getAttribute('#book', 'href'), /api=/);
  } finally {
    await context.close();
  }
});

test('a local page hears an http(s) ?api=, and carries it on; it ignores any other address', async () => {
  const heard = await open(`${local}/login/?api=${encodeURIComponent(localApi)}`);
  try {
    assert.equal(await heard.page.evaluate(() => window.Akoste.api), localApi);
    assert.equal(await heard.page.evaluate(() => window.Akoste.keep), '?api=' + encodeURIComponent(localApi));
  } finally {
    await heard.context.close();
  }
  const ignored = await open(`${local}/login/?api=${encodeURIComponent('javascript:alert(1)')}`);
  try {
    assert.equal(await ignored.page.evaluate(() => window.Akoste.api), API);
    assert.equal(await ignored.page.evaluate(() => window.Akoste.keep), '');
  } finally {
    await ignored.context.close();
  }
});

test('an address the API answers is followed at https only (and at http on a local page)', async () => {
  const { page, context } = await open(`${PRODUCTION}/login/`);
  try {
    const followable = await page.evaluate(() =>
      ['javascript:alert(1)', 'data:text/html,x', 'http://pay.example/', 'https://pay.example/a', '', null].map(u =>
        window.Akoste.followable(u),
      ),
    );
    assert.deepEqual(followable, [null, null, null, 'https://pay.example/a', null, null]);
  } finally {
    await context.close();
  }
  const onLocal = await open(`${local}/login/`);
  try {
    assert.equal(
      await onLocal.page.evaluate(() => window.Akoste.followable('http://pay.example/')),
      'http://pay.example/',
    );
    assert.equal(await onLocal.page.evaluate(() => window.Akoste.followable('javascript:alert(1)')), null);
  } finally {
    await onLocal.context.close();
  }
});

/** An executed payment's approval whose provider's page is `actionUrl`. */
const paid = actionUrl => (method, path) =>
  method === 'GET' && path === '/accounts/me/approvals'
    ? { status: 200, data: [{ id: 'ap1', status: 'executed', operation: 'PayBooking', arguments: {}, requestedAt: '2026-12-01T10:00:00Z', expiresAt: '2026-12-01T11:00:00Z', result: { actionUrl } }] } // prettier-ignore
    : { status: 404, data: { error: 'NotFound' } };

test('an approved payment whose page is a javascript: address is not followed, and the page says it cannot go on', async () => {
  const { page, context } = await open(`${PRODUCTION}/en/approvals/#ap1`, {
    token: 'a-token',
    answer: paid('javascript:document.title="taken"'),
  });
  try {
    await page.locator('#decision .alert.error', { hasText: 'Akoste cannot be reached' }).waitFor();
    await page.waitForTimeout(2000);
    assert.equal(page.url(), `${PRODUCTION}/en/approvals/#ap1`);
    assert.notEqual(await page.title(), 'taken');
    assert.equal(await page.locator('a[href^="javascript:"]').count(), 0);
  } finally {
    await context.close();
  }
});

test("an approved payment whose page is at https goes to the provider's page", async () => {
  const { page, context } = await open(`${PRODUCTION}/en/approvals/#ap1`, {
    token: 'a-token',
    answer: paid('https://pay.example/checkout'),
  });
  try {
    await page.waitForURL('https://pay.example/checkout');
  } finally {
    await context.close();
  }
});

for (const next of [
  '/\\evil.example',
  '/\t/evil.example',
  '//evil.example',
  'javascript:alert(1)',
  'https://evil.example/',
]) {
  test(`after signing in, next=${JSON.stringify(next)} stays on the site, on the account page`, async () => {
    const { page, context, w } = await open(`${PRODUCTION}/login/?next=${encodeURIComponent(next)}`, { answer: login });
    try {
      await page.fill('#email', 'someone@example.com');
      await page.fill('#password', PASSWORD);
      await page.click('#submit');
      await page.waitForURL(`${PRODUCTION}/account/`);
      assert.deepEqual(
        w.elsewhere.filter(at => at.includes('evil.example')),
        [],
      );
    } finally {
      await context.close();
    }
  });
}

test('after signing in, next names a page of the site, and goes back to it', async () => {
  const { page, context } = await open(`${PRODUCTION}/login/?next=${encodeURIComponent('/bookings/?x=1#b1')}`, { answer: login }); // prettier-ignore
  try {
    await page.fill('#email', 'someone@example.com');
    await page.fill('#password', PASSWORD);
    await page.click('#submit');
    await page.waitForURL(`${PRODUCTION}/bookings/?x=1#b1`);
  } finally {
    await context.close();
  }
});

test("every page's Content-Security-Policy keeps a script from sending to another host", async () => {
  for (const path of ['/login/', '/en/search/', '/host/payouts/', '/embed/listing.html', '/404.html']) {
    const { page, context, w } = await open(`${PRODUCTION}${path}`);
    try {
      const policy = await page.getAttribute('meta[http-equiv="Content-Security-Policy"]', 'content');
      assert.match(policy, /connect-src 'self' https:\/\/api\.akoste\.exostic\.com[ ;]/, path);
      assert.match(policy, /object-src 'none'/, path);
      assert.match(policy, /base-uri 'self'/, path);
      const sent = await page.evaluate(async evil => {
        try {
          await fetch(evil + '/steal');
          return true;
        } catch {
          return false;
        }
      }, EVIL);
      assert.equal(sent, false, `${path} let a script send to ${EVIL}`);
      assert.deepEqual(
        w.elsewhere.filter(at => at.startsWith(EVIL)),
        [],
        path,
      );
      for (let i = 0; i < 20 && !w.violations.length; i++) await page.waitForTimeout(50);
      assert.ok(
        w.violations.some(v => v.startsWith('connect-src') && v.includes('evil.example')),
        path,
      );
    } finally {
      await context.close();
    }
  }
});
