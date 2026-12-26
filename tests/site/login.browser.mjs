// Signing in on the site (request 77), in a real browser (Chromium, through Playwright): two steps for an account with two-factor
// sign-in — the email and the password, then the code of the authenticator app on a screen of its own, sent with the email and the
// password kept from the first step; a wrong code refused on that screen; another account back to the first step; one step for an
// account without it; in both languages, on a phone and on a desktop, in the light and the dark scheme, with axe's WCAG 2.2 AA rules.
// The API is a fake answered here: nothing outside is reached. `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each.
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
const PASSWORD = 'a-long-password';
const TEMPORARY = 'Abcd2345Efgh';
const OWN = 'my-very-own-password';

/**
 * The fake API: `POST /accounts/login` as the server answers it — a wrong password `401 { error }`, a missing or wrong second proof
 * `401 { twoFactorRequired: true }` for the account protected by it, a token otherwise; what was sent is kept.
 */
function answer(w, method, url, body) {
  const path = url.slice(API.length);
  if (method === 'POST' && path === '/accounts/login') {
    w.sent.push(body);
    if (body.email === 'invited@example.com' && body.password === TEMPORARY)
      return { status: 422, data: { error: 'PasswordChangeRequired', message: 'temporary' } };
    if (body.email === 'invited@example.com' && body.password === OWN)
      return { status: 200, data: { token: 'a-token' } };
    if (body.email === 'expired@example.com' && body.password === TEMPORARY)
      return { status: 422, data: { error: 'TemporaryPasswordExpired', message: 'expired' } };
    if (body.password !== PASSWORD) return { status: 401, data: { error: 'SignInRefused', message: 'refused' } };
    if (body.email === 'protected@example.com' && body.code !== '123456' && body.recoveryCode !== 'abcd-efgh')
      return { status: 401, data: { twoFactorRequired: true } };
    return { status: 200, data: { token: 'a-token' } };
  }
  if (method === 'POST' && path === '/accounts/password/replace-temporary') {
    w.replaced.push(body);
    return { status: 202, data: { operationId: 'op-replace' } };
  }
  if (method === 'GET' && path === '/operations/op-replace')
    return { status: 200, data: { status: 'SUCCESS', result: {} } };
  if (method === 'GET' && path === '/accounts/me')
    return { status: 200, data: { id: 'a1', email: 'protected@example.com', roles: ['traveller'] } };
  return { status: 404, data: { error: 'NotFound' } };
}

/** A page of a new context, not signed in, with every outside request answered by the fake API or mocked. */
async function open(path, { device = DESKTOP, colorScheme = 'light' } = {}) {
  const w = { sent: [], replaced: [] };
  const context = await browser.newContext({ ...device, colorScheme });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(API)) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204 });
      const body = request.postData() ? JSON.parse(request.postData()) : undefined;
      const { status, data } = answer(w, request.method(), url, body);
      return route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(data),
      });
    }
    if (/fonts\.(googleapis|gstatic)\.com/.test(url))
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>mocked</title>' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${origin}${path}`);
  return { page, context, errors, w };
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

const PAGES = [
  {
    path: '/login/',
    lang: 'fr',
    signIn: 'Se connecter',
    codeTitle: 'Vérification en deux étapes',
    verify: 'Vérifier',
    back: 'Utiliser un autre compte',
    wrong: /Ce code n'est pas le bon/,
    bad: /E-mail ou mot de passe incorrect/,
    chooseTitle: 'Choisir votre mot de passe',
    choose: 'Enregistrer et se connecter',
    mismatch: /ne sont pas identiques/,
    expired: /a expiré/,
  },
  {
    path: '/en/login/',
    lang: 'en',
    signIn: 'Sign in',
    codeTitle: 'Two-step verification',
    verify: 'Verify',
    back: 'Use another account',
    wrong: /This code is not the right one/,
    bad: /Wrong email or password/,
    chooseTitle: 'Choose your password',
    choose: 'Save and sign in',
    mismatch: /are not the same|do not match/,
    expired: /has expired/,
  },
];

const visible = (page, selector) => page.locator(selector).isVisible();

for (const t of PAGES) {
  test(`${t.path} has an invited account choose its own password in place of the temporary one, then signs it in (ADR 237)`, async () => {
    const { page, context, errors, w } = await open(t.path, { device: PHONE });
    try {
      await page.fill('#email', 'invited@example.com');
      await page.fill('#password', TEMPORARY);
      await page.click('#submit');
      await page.locator('h1', { hasText: t.chooseTitle }).waitFor();
      assert.equal(await visible(page, '#credentials'), false);
      assert.equal(await visible(page, '#choose'), true);
      assert.equal(await page.locator('#submit').textContent(), t.choose);
      assert.match(await page.locator('#lede').textContent(), /invited@example\.com/);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'newPassword');
      await fits(page);
      assert.deepEqual(await axe(page), []);
      await shot(page, `login-${t.lang}-choose`);

      await page.fill('#newPassword', OWN);
      await page.fill('#confirm', 'something-else');
      await page.click('#submit');
      await page.locator('#alert', { hasText: t.mismatch }).waitFor();
      assert.deepEqual(w.replaced, []);

      await page.fill('#confirm', OWN);
      await page.click('#submit');
      // Replaced, then signed in with the person's own password.
      for (let i = 0; i < 100 && w.sent.length < 2; i++) await page.waitForTimeout(20);
      assert.deepEqual(w.replaced, [{ email: 'invited@example.com', temporaryPassword: TEMPORARY, password: OWN }]);
      assert.deepEqual(w.sent.at(-1), { email: 'invited@example.com', password: OWN });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${t.path} says a temporary password has expired, with the way to a new one (ADR 237)`, async () => {
    const { page, context, errors } = await open(t.path);
    try {
      await page.fill('#email', 'expired@example.com');
      await page.fill('#password', TEMPORARY);
      await page.click('#submit');
      await page.locator('#alert', { hasText: t.expired }).waitFor();
      assert.equal(await page.locator('#alert a[href*="reset/"]').count(), 1);
      assert.equal(await visible(page, '#credentials'), true);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      test(`${t.path} asks a protected account its code on a screen of its own (${deviceName}, ${colorScheme})`, async () => {
        const { page, context, errors, w } = await open(t.path, { device, colorScheme });
        try {
          assert.equal(await page.locator('h1').textContent(), t.signIn);
          assert.equal(await visible(page, '#twofactor'), false);
          assert.deepEqual(await axe(page), []);
          await shot(page, `login-${t.lang}-${deviceName}-${colorScheme}-1`);

          await page.fill('#email', 'protected@example.com');
          await page.fill('#password', PASSWORD);
          await page.click('#submit');

          // The second step: the code alone, the email named, the links of the first step gone.
          await page.locator('h1', { hasText: t.codeTitle }).waitFor();
          assert.equal(await visible(page, '#credentials'), false);
          assert.equal(await visible(page, '#twofactor'), true);
          assert.equal(await visible(page, '#back'), true);
          assert.equal(await page.locator('#submit').textContent(), t.verify);
          assert.match(await page.locator('#lede').textContent(), /protected@example\.com/);
          assert.equal(await page.locator('.auth-card > .switch:visible').count(), 0);
          assert.equal(await page.evaluate(() => document.activeElement.id), 'code');
          await fits(page);
          assert.deepEqual(await axe(page), []);
          await shot(page, `login-${t.lang}-${deviceName}-${colorScheme}-2`);
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
        assert.deepEqual(w.sent, [{ email: 'protected@example.com', password: PASSWORD }]);
      });
    }
  }

  test(`${t.path} refuses a wrong code on the second step, then signs in with the right one, the email and password kept`, async () => {
    const { page, context, errors, w } = await open(t.path);
    try {
      await page.fill('#email', 'protected@example.com');
      await page.fill('#password', PASSWORD);
      await page.click('#submit');
      await page.locator('h1', { hasText: t.codeTitle }).waitFor();

      await page.fill('#code', '000000');
      await page.click('#submit');
      await page.locator('#alert', { hasText: t.wrong }).waitFor();
      assert.equal(await page.locator('h1').textContent(), t.codeTitle);
      assert.equal(await page.inputValue('#code'), '');
      assert.equal(await page.locator('#submit').textContent(), t.verify);

      await page.fill('#code', '123 456');
      await page.click('#submit');
      await page.waitForURL(/\/account\//);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
    assert.deepEqual(w.sent, [
      { email: 'protected@example.com', password: PASSWORD },
      { email: 'protected@example.com', password: PASSWORD, code: '000000' },
      { email: 'protected@example.com', password: PASSWORD, code: '123456' },
    ]);
  });

  test(`${t.path} takes a recovery code on the second step, and another account goes back to the first`, async () => {
    const { page, context, w } = await open(t.path);
    try {
      await page.fill('#email', 'protected@example.com');
      await page.fill('#password', PASSWORD);
      await page.click('#submit');
      await page.locator('h1', { hasText: t.codeTitle }).waitFor();

      await page.click('#back');
      assert.equal(await page.locator('h1').textContent(), t.signIn);
      assert.equal(await visible(page, '#credentials'), true);
      assert.equal(await visible(page, '#twofactor'), false);
      assert.equal(await page.locator('#submit').textContent(), t.signIn);
      assert.equal(await page.locator('.auth-card > .switch:visible').count(), 2);

      await page.click('#submit');
      await page.locator('h1', { hasText: t.codeTitle }).waitFor();
      await page.fill('#code', 'abcd-efgh');
      await page.click('#submit');
      await page.waitForURL(/\/account\//);
    } finally {
      await context.close();
    }
    assert.deepEqual(w.sent.at(-1), { email: 'protected@example.com', password: PASSWORD, recoveryCode: 'abcd-efgh' });
  });

  test(`${t.path} signs in at once an account without two-factor sign-in, and refuses a wrong password on the first step`, async () => {
    const { page, context, w } = await open(t.path);
    try {
      await page.fill('#email', 'plain@example.com');
      await page.fill('#password', 'not-the-password');
      await page.click('#submit');
      await page.locator('#alert', { hasText: t.bad }).waitFor();
      assert.equal(await page.locator('h1').textContent(), t.signIn);
      assert.equal(await visible(page, '#twofactor'), false);

      await page.fill('#password', PASSWORD);
      await page.click('#submit');
      await page.waitForURL(/\/account\//);
    } finally {
      await context.close();
    }
    assert.deepEqual(
      w.sent.map(body => Object.keys(body).sort()),
      [
        ['email', 'password'],
        ['email', 'password'],
      ],
    );
  });
}
